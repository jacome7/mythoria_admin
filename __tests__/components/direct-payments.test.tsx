import { fireEvent, render, screen, within } from '@testing-library/react';
import DirectPayments from '@/app/revenue/payments/page';

jest.mock('@/lib/hooks/useAdminAuth', () => ({ useAdminAuth: jest.fn() }));

const order = {
  authorId: 'author-id',
  product: 'audiobook',
  status: 'ready',
  priceCents: 300,
  walletCents: 0,
  stripeCents: 300,
  refundedCents: 0,
  convertedCents: 0,
};

const originalFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = originalFetch;
  jest.restoreAllMocks();
});

it('shows refund progress and offers only the unreserved amount', async () => {
  globalThis.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      orders: [
        { ...order, id: 'full', pendingRefundCents: 300, refundableCents: 0 },
        {
          ...order,
          id: 'partial',
          refundedCents: 50,
          pendingRefundCents: 100,
          refundableCents: 150,
        },
        { ...order, id: 'older-overview' },
      ],
      wallet: null,
      ledger: [],
      prices: {},
      print: {},
      ground: 0,
      extraChapter: 0,
    }),
  });
  jest.spyOn(window, 'scrollTo').mockImplementation(() => {});
  render(<DirectPayments />);

  const full = within(await screen.findByRole('row', { name: /full/ }));
  const partial = within(screen.getByRole('row', { name: /partial/ }));
  const older = within(screen.getByRole('row', { name: /older-overview/ }));
  const headers = screen.getAllByRole('columnheader');
  const pendingIndex = headers.indexOf(
    screen.getByRole('columnheader', { name: 'Refund pending' }),
  );
  const availableIndex = headers.indexOf(
    screen.getByRole('columnheader', { name: 'Refund available' }),
  );
  expect(full.getAllByRole('cell')[pendingIndex]).toHaveTextContent('€3.00');
  expect(full.getAllByRole('cell')[availableIndex]).toHaveTextContent('€0.00');
  expect(full.queryByRole('button', { name: 'Refund' })).toBeNull();
  expect(older.queryByRole('button', { name: 'Refund' })).toBeNull();
  expect(partial.getAllByRole('cell')[pendingIndex]).toHaveTextContent('€1.00');
  expect(partial.getAllByRole('cell')[availableIndex]).toHaveTextContent('€1.50');

  fireEvent.click(partial.getByRole('button', { name: 'Refund' }));
  const amount = screen.getByRole('spinbutton', { name: 'Amount in euros' });
  expect(amount).toHaveValue(1.5);
  expect(amount).toHaveAttribute('max', '1.5');
});

it('displays the posted wallet return alongside the settled Stripe refund', async () => {
  globalThis.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({
      orders: [
        {
          ...order,
          id: 'split-refund',
          status: 'refunded',
          priceCents: 250,
          walletCents: 100,
          stripeCents: 150,
          refundedCents: 150,
          walletReturnedCents: 100,
          refundableCents: 0,
        },
        { ...order, id: 'older-overview' },
      ],
      wallet: null,
      ledger: [],
      prices: {},
      print: {},
      ground: 0,
      extraChapter: 0,
    }),
  });
  render(<DirectPayments />);

  const split = within(await screen.findByRole('row', { name: /split-refund/ }));
  const older = within(screen.getByRole('row', { name: /older-overview/ }));
  const headers = screen.getAllByRole('columnheader');
  const refunded = headers.indexOf(screen.getByRole('columnheader', { name: 'Refunded' }));
  const returned = headers.indexOf(
    screen.getByRole('columnheader', { name: 'Returned to balance' }),
  );
  expect(split.getAllByRole('cell')[refunded]).toHaveTextContent('€1.50');
  expect(split.getAllByRole('cell')[returned]).toHaveTextContent('€1.00');
  expect(older.getAllByRole('cell')[returned]).toHaveTextContent('—');
});

const lookupError = 'No confirmation. Reconcile before retrying.';

function overviewResponse(id: string, refundableCents = 0) {
  return {
    ok: true,
    json: async () => ({
      orders: [{ ...order, id, refundableCents }],
      wallet: null,
      ledger: [],
      prices: {},
      print: {},
      ground: 0,
      extraChapter: 0,
    }),
  };
}

function lookupFailure() {
  return { ok: false, json: async () => ({ error: lookupError }) };
}

it('clears a timeout notice when the manual lookup succeeds', async () => {
  globalThis.fetch = jest
    .fn()
    .mockResolvedValueOnce(lookupFailure())
    .mockResolvedValueOnce(overviewResponse('fresh-order'));
  render(<DirectPayments />);

  expect(await screen.findByRole('status')).toHaveTextContent(lookupError);
  fireEvent.click(screen.getByRole('button', { name: 'Look up' }));

  expect(await screen.findByRole('row', { name: /fresh-order/ })).toBeVisible();
  expect(screen.queryByRole('status')).not.toBeInTheDocument();
});

it.each([true, false])(
  'keeps the refund outcome through an automatic refresh and clears it on a successful manual lookup (refresh succeeds: %s)',
  async (refreshSucceeds) => {
    globalThis.fetch = jest
      .fn()
      .mockResolvedValueOnce(overviewResponse('refundable-order', 300))
      .mockResolvedValueOnce({ ok: true, json: async () => ({ status: 'succeeded' }) })
      .mockResolvedValueOnce(refreshSucceeds ? overviewResponse('refunded-order') : lookupFailure())
      .mockResolvedValueOnce(overviewResponse('new-lookup'));
    jest.spyOn(window, 'scrollTo').mockImplementation(() => {});
    render(<DirectPayments />);

    fireEvent.click(await screen.findByRole('button', { name: 'Refund' }));
    fireEvent.change(screen.getByPlaceholderText('Reason and support ticket'), {
      target: { value: 'Customer support request' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Confirm €3.00' }));

    if (refreshSucceeds) {
      expect(await screen.findByRole('row', { name: /refunded-order/ })).toBeVisible();
    } else {
      expect(await screen.findByText(/Could not refresh the overview/)).toBeVisible();
    }
    expect(screen.getByRole('status')).toHaveTextContent('succeeded');
    expect(screen.getByRole('status')).not.toHaveTextContent(lookupError);

    fireEvent.click(screen.getByRole('button', { name: 'Look up' }));
    expect(await screen.findByRole('row', { name: /new-lookup/ })).toBeVisible();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  },
);
