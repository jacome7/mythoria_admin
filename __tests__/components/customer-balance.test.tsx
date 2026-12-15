import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { CustomerBalance, type WalletOverview } from '@/components/CustomerBalance';

const account = {
  authorId: '37c3bdfe-4daa-4719-8aa5-a51262cf7bb9',
  displayName: 'Ana Costa',
  email: 'ana@example.test',
  eligible: true,
};
const overview: WalletOverview = { customer: account, wallet: { balanceCents: 480 }, ledger: [] };
const fetchMock = jest.fn();
const originalFetch = globalThis.fetch;

const dialogMethods = {
  showModal: function (this: HTMLDialogElement) {
    this.setAttribute('open', '');
  },
  close: function (this: HTMLDialogElement) {
    this.removeAttribute('open');
  },
};
const dialogDescriptors = Object.getOwnPropertyDescriptors(HTMLDialogElement.prototype);
beforeAll(() => {
  for (const [name, value] of Object.entries(dialogMethods)) {
    Object.defineProperty(HTMLDialogElement.prototype, name, { value, configurable: true });
  }
});
afterAll(() => {
  for (const name of Object.keys(dialogMethods)) {
    const descriptor = dialogDescriptors[name as keyof typeof dialogDescriptors];
    if (descriptor) Object.defineProperty(HTMLDialogElement.prototype, name, descriptor);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, name);
  }
});
beforeEach(() => {
  sessionStorage.clear();
  fetchMock.mockReset();
  globalThis.fetch = fetchMock;
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  jest.restoreAllMocks();
});

function json(value: unknown, ok = true) {
  return { ok, json: async () => value };
}

function openAndFill() {
  fireEvent.click(screen.getByRole('button', { name: 'Add balance' }));
  screen.getByText('ana@example.test');
  fireEvent.change(screen.getByLabelText('Amount in euros'), { target: { value: '2,50' } });
  fireEvent.change(screen.getByLabelText(/Internal notes/), {
    target: { value: 'Ticket example' },
  });
  return screen.getByRole('button', { name: 'Add €2.50' });
}

function body(call: number) {
  return JSON.parse(String(fetchMock.mock.calls[call][1].body));
}

it('keeps the original request through navigation and verifies it before replaying', async () => {
  fetchMock.mockRejectedValueOnce(new Error('Lost response'));
  const refresh = jest.fn().mockResolvedValue(undefined);
  const first = render(<CustomerBalance overview={overview} refresh={refresh} />);
  fireEvent.click(openAndFill());
  await screen.findByRole('button', { name: 'Verify and recover grant' });
  const submitted = body(0);
  expect(submitted).toMatchObject({
    authorId: account.authorId,
    amountCents: 250,
    reason: 'Customer compensation · Ticket example',
  });
  first.unmount();

  const other = {
    ...account,
    authorId: 'cdbbb3d5-fd9c-431c-95c9-bc8bb13040db',
    email: 'other@example.test',
  };
  const page = render(
    <CustomerBalance overview={{ ...overview, customer: other }} refresh={refresh} />,
  );
  expect(screen.queryByRole('button', { name: 'Review pending grant' })).not.toBeInTheDocument();
  page.rerender(<CustomerBalance overview={overview} refresh={refresh} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Review pending grant' }));
  fetchMock.mockResolvedValueOnce(
    json({ applied: true, amountCents: 250, notification: 'unknown' }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'Verify and recover grant' }));
  await screen.findByText('€2.50 added. Email delivery is unconfirmed.');
  expect(body(1)).toEqual({
    operation: 'grantStatus',
    authorId: account.authorId,
    requestKey: submitted.requestKey,
    notifyAmountCents: submitted.amountCents,
  });
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(refresh).toHaveBeenCalledTimes(1);
});

it('replays the original mutation only after confirming the grant is absent', async () => {
  fetchMock.mockRejectedValueOnce(new Error('Lost response'));
  render(<CustomerBalance overview={overview} refresh={jest.fn().mockResolvedValue(undefined)} />);
  fireEvent.click(openAndFill());
  const retry = await screen.findByRole('button', { name: 'Verify and recover grant' });
  fetchMock.mockResolvedValueOnce(json({ applied: false }));
  fetchMock.mockResolvedValueOnce(json({ ok: true, amountCents: 250, notification: 'sent' }));
  fireEvent.click(retry);
  await screen.findByText('€2.50 added. Customer email sent.');
  expect(body(2)).toEqual(body(0));
});

it('prevents a double submit and preserves confirmation when refreshing the balance fails', async () => {
  let complete!: (value: ReturnType<typeof json>) => void;
  fetchMock.mockReturnValueOnce(
    new Promise((resolve) => {
      complete = resolve;
    }),
  );
  const refresh = jest.fn().mockRejectedValue(new Error('Offline'));
  render(<CustomerBalance overview={overview} refresh={refresh} />);
  const submit = openAndFill();
  fireEvent.click(submit);
  fireEvent.submit(screen.getByRole('dialog').querySelector('form')!);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await act(async () => complete(json({ ok: true, amountCents: 250, notification: 'sent' })));
  await screen.findByText('€2.50 added. Customer email sent. Refresh to view the latest balance.');
  expect(screen.getByRole('button', { name: 'Add balance' })).toBeDisabled();
});

it('lets the operator edit a rejected grant without reusing the pending request', async () => {
  fetchMock.mockResolvedValueOnce(
    json({ error: 'Balance grants are disabled.', rejected: true }, false),
  );
  render(<CustomerBalance overview={overview} refresh={jest.fn()} />);
  fireEvent.click(openAndFill());
  await waitFor(() => expect(screen.getByLabelText('Amount in euros')).not.toBeDisabled());
  fireEvent.change(screen.getByLabelText('Amount in euros'), { target: { value: '3.75' } });
  fetchMock.mockResolvedValueOnce(json({ ok: true, amountCents: 375, notification: 'sent' }));
  fireEvent.click(screen.getByRole('button', { name: 'Add €3.75' }));
  await screen.findByText('€3.75 added. Customer email sent.');
  expect(body(1)).toMatchObject({ amountCents: 375 });
  expect(body(1).requestKey).not.toBe(body(0).requestKey);
});
