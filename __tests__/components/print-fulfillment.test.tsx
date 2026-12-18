import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { PrintFulfillment, PrintSettings } from '@/components/PrintFulfillment';

const ticketId = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const firstQuoteId = 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
const selectedQuoteId = 'cccccccc-cccc-4ccc-cccc-cccccccccccc';
const manualOrder = {
  provider: 'manual',
  status: 'proof_ready',
  proofVersion: 3,
  copies: 1,
  binding: 'paperback',
  review: { status: 'approved', deadline: null },
  proof: {
    qaPassed: true,
    pageCount: 36,
    interiorUrl: 'https://print.example/interior',
    coverUrl: 'https://print.example/cover',
    sentAt: '2026-11-24',
    issues: ['image_below_300_ppi'],
  },
  holdReason: null,
  quote: null,
  vendor: null,
  lastError: null,
  maxEurPerCopy: 0,
  shippingAddress: { name: 'Customer', street1: 'Street', city: 'Lisbon', country_code: 'PT' },
  taxIdPresent: false,
};

const fetchMock = jest.fn();
const originalFetch = globalThis.fetch;
beforeEach(() => {
  fetchMock.mockReset();
  globalThis.fetch = fetchMock;
});
afterEach(() => {
  globalThis.fetch = originalFetch;
});

function json(data: unknown) {
  return { ok: true, json: async () => ({ data }) };
}

const ground = { shippingLevel: 'GROUND', totalEur: 30, perCopyEur: 15 };
const express = {
  shippingLevel: 'EXPRESS',
  totalEur: 39.5,
  perCopyEur: 19.75,
  estimatedArrival: { earliest: '2026-12-01', latest: '2026-12-03' },
};
const quotedOrder = {
  ...manualOrder,
  provider: 'lulu',
  adminOrder: true,
  copies: 2,
  maxEurPerCopy: 25,
  proof: { ...manualOrder.proof, sentAt: null, supplierValidated: true },
  quote: {
    ...ground,
    confirmationId: firstQuoteId,
    options: [ground, express],
    cheapestShippingLevel: ground.shippingLevel,
    fastestShippingLevel: express.shippingLevel,
  },
};

it('offers preparation and blocks release when a legacy A5 proof needs Lulu file validation', async () => {
  fetchMock.mockResolvedValueOnce(
    json({ ...quotedOrder, proof: { ...quotedOrder.proof, supplierValidated: false } }),
  );
  render(<PrintFulfillment ticketId={ticketId} ticketStatus="open" />);

  expect(await screen.findByText('Lulu file validation pending')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Prepare proof and quote' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'Submit to Lulu' })).not.toBeInTheDocument();
});

it('compares tracked delivery choices and requires fresh approval of the selected landed total', async () => {
  const selected = {
    ...quotedOrder,
    quote: { ...quotedOrder.quote, ...express, confirmationId: selectedQuoteId },
  };
  fetchMock
    .mockResolvedValueOnce(json(quotedOrder))
    .mockResolvedValueOnce(json(selected))
    .mockResolvedValueOnce(json({ ...selected, status: 'submitted' }));
  render(<PrintFulfillment ticketId={ticketId} ticketStatus="open" />);

  const cheapest = await screen.findByRole('radio', { name: 'Cheapest tracked · GROUND' });
  const fastest = screen.getByRole('radio', { name: 'Fastest tracked · EXPRESS' });
  const approve = screen.getByLabelText('I reviewed admin proof version 3.');
  const amount = screen.getByLabelText('Confirm total EUR');
  const submit = screen.getByRole('button', { name: 'Submit to Lulu' });
  expect(cheapest).toBeChecked();
  expect(cheapest).toHaveAccessibleDescription(
    '€30.00 total including tax · €15.00 per copy Estimated arrival unknown',
  );
  expect(fastest).toHaveAccessibleDescription(
    '€39.50 total including tax · €19.75 per copy · +€9.50 vs cheapest Estimated arrival 2026-12-01 – 2026-12-03',
  );
  fireEvent.click(approve);
  fireEvent.change(amount, { target: { value: '30' } });
  expect(submit).toBeEnabled();

  await act(async () => {
    fireEvent.click(fastest);
  });
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
    operation: 'selectShipping',
    ticketId,
    shippingLevel: 'EXPRESS',
    confirmationId: firstQuoteId,
    proofVersion: 3,
  });
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(fastest).toBeChecked();
  expect(approve).not.toBeChecked();
  expect(amount).toHaveValue(null);
  expect(submit).toBeDisabled();
  fireEvent.click(approve);
  fireEvent.change(amount, { target: { value: '30' } });
  expect(submit).toBeDisabled();
  fireEvent.change(amount, { target: { value: '39.50' } });
  expect(submit).toBeEnabled();

  await act(async () => {
    fireEvent.click(submit);
  });
  expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual({
    operation: 'submit',
    ticketId,
    confirmationId: selectedQuoteId,
    checkedInbox: true,
    confirmedTotalEur: 39.5,
    proofVersion: 3,
  });
});

it('preserves the Faster delivery option and requires a Lulu GROUND quote before release', async () => {
  const fasterOrder = {
    ...quotedOrder,
    adminOrder: false,
    orderOrigin: 'customer',
    deliveryPriority: 'faster',
    fasterDeliveryCredits: 9,
    proof: { ...quotedOrder.proof, sentAt: '2026-12-11' },
  };
  fetchMock
    .mockResolvedValueOnce(json({ ...fasterOrder, quote: { ...fasterOrder.quote, ...express } }))
    .mockResolvedValueOnce(json(fasterOrder));
  render(<PrintFulfillment ticketId={ticketId} ticketStatus="open" />);

  expect(await screen.findByText(/Faster delivery · Lulu Ground/)).toBeInTheDocument();
  expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Select manual' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Submit to Lulu' })).not.toBeInTheDocument();
  expect(
    screen.getByText(/Faster delivery requires a current Lulu GROUND quote/),
  ).toBeInTheDocument();

  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Refresh Lulu delivery options' }));
  });
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
    operation: 'refreshShipping',
    ticketId,
    confirmationId: firstQuoteId,
    proofVersion: 3,
  });
  expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Submit to Lulu' })).toBeDisabled();
});

it('displays the recorded euro add-on on a direct-payment print order', async () => {
  fetchMock.mockResolvedValueOnce(
    json({
      ...quotedOrder,
      deliveryPriority: 'faster',
      fasterDeliveryCredits: 0,
      fasterDeliveryCents: 900,
    }),
  );
  render(<PrintFulfillment ticketId={ticketId} ticketStatus="open" />);

  expect(
    await screen.findByText(/Faster delivery · Lulu Ground · €9.00 per order/),
  ).toBeInTheDocument();
});

it('preserves a legacy quote until refreshed and displays a single choice when both ranks match', async () => {
  fetchMock
    .mockResolvedValueOnce(
      json({ ...quotedOrder, quote: { ...ground, confirmationId: firstQuoteId } }),
    )
    .mockResolvedValueOnce(
      json({
        ...quotedOrder,
        quote: {
          ...express,
          confirmationId: selectedQuoteId,
          options: [express],
          cheapestShippingLevel: 'EXPRESS',
          fastestShippingLevel: 'EXPRESS',
        },
      }),
    );
  render(<PrintFulfillment ticketId={ticketId} ticketStatus="open" />);

  expect(await screen.findByText(/Lulu quote €30.00/)).toBeInTheDocument();
  expect(screen.queryByRole('radio')).not.toBeInTheDocument();
  const refresh = screen.getByRole('button', { name: 'Refresh Lulu delivery options' });
  await act(async () => {
    fireEvent.click(refresh);
  });
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
    operation: 'refreshShipping',
    ticketId,
    confirmationId: firstQuoteId,
    proofVersion: 3,
  });
  expect(screen.getAllByRole('radio')).toHaveLength(1);
  expect(
    screen.getByRole('radio', { name: 'Cheapest and fastest tracked · EXPRESS' }),
  ).toBeChecked();
  expect(screen.getByRole('button', { name: 'Submit to Lulu' })).toBeDisabled();
});

it('reloads the ticket after another operator updates the shipping quote', async () => {
  fetchMock
    .mockResolvedValueOnce(json(quotedOrder))
    .mockResolvedValueOnce({
      ok: false,
      status: 409,
      json: async () => ({ error: 'Reload the ticket to review the current shipping quote.' }),
    })
    .mockResolvedValueOnce(
      json({
        ...quotedOrder,
        quote: { ...quotedOrder.quote, ...express, confirmationId: selectedQuoteId },
      }),
    );
  render(<PrintFulfillment ticketId={ticketId} ticketStatus="open" />);

  const fastest = await screen.findByRole('radio', { name: 'Fastest tracked · EXPRESS' });
  await act(async () => {
    fireEvent.click(fastest);
  });
  expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual({ operation: 'get', ticketId });
  expect(fastest).toBeChecked();
  expect(screen.getByRole('alert')).toHaveTextContent('current shipping quote');
  expect(screen.getByRole('button', { name: 'Submit to Lulu' })).toBeDisabled();
});

it('compares entered and suggested delivery fields and requires fresh confirmation after edits', async () => {
  fetchMock.mockResolvedValue(
    json({
      ...manualOrder,
      provider: 'lulu',
      status: 'held',
      holdReason: 'Confirm delivery address',
      addressReview: { proofVersion: 3, suggested: { city: 'Porto' } },
    }),
  );
  render(<PrintFulfillment ticketId={ticketId} ticketStatus="open" />);
  expect(await screen.findByRole('table', { name: 'Lulu address check' })).toHaveTextContent(
    'Lisbon',
  );
  fireEvent.click(screen.getByRole('button', { name: 'Use suggested fields' }));
  expect(screen.getByLabelText('City')).toHaveValue('Porto');
  const confirm = screen.getByText('The customer confirmed this address.');
  fireEvent.click(confirm);
  fireEvent.change(screen.getByLabelText('City'), { target: { value: 'Gaia' } });
  expect(screen.getByRole('button', { name: 'Save customer-confirmed address' })).toBeDisabled();
});

it('keeps settings disabled until the configured defaults are loaded', async () => {
  fetchMock.mockResolvedValueOnce(
    json({ defaultProvider: 'none', maxEurPerCopy: 0, hardcoverCredits: null }),
  );
  render(<PrintSettings />);

  expect(screen.getByRole('button', { name: 'Save settings' })).toBeDisabled();
  expect(await screen.findByDisplayValue('0')).toBeInTheDocument();
  expect(screen.getByLabelText('Default provider')).toHaveValue('none');
  expect(screen.getByLabelText('Customer proof review period (hours)')).toHaveValue(24);
  expect(screen.getByLabelText('Automatically send eligible paid orders to Lulu')).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Default provider'), { target: { value: 'lulu' } });
  expect(screen.getByLabelText('Automatically send eligible paid orders to Lulu')).toBeChecked();
  expect(screen.queryByLabelText('Enable hardcover pricing')).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Direct payments' })).toHaveAttribute(
    'href',
    '/revenue/payments',
  );
});

it('preserves an existing Lulu pause when settings are loaded and saved', async () => {
  fetchMock
    .mockResolvedValueOnce(
      json({ defaultProvider: 'lulu', automaticLuluRelease: false, maxEurPerCopy: 40 }),
    )
    .mockResolvedValueOnce(json({}));
  render(<PrintSettings />);
  await screen.findByDisplayValue('40');
  expect(
    screen.getByLabelText('Automatically send eligible paid orders to Lulu'),
  ).not.toBeChecked();
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
  });
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toMatchObject({
    defaultProvider: 'lulu',
    automaticLuluRelease: false,
  });
});

it.each([true, false])(
  'allows pausing and blocks enabling when the partner backlog is unavailable (%s)',
  async (automaticPartnerRelease) => {
    fetchMock
      .mockResolvedValueOnce(
        json({
          defaultProvider: 'none',
          maxEurPerCopy: 0,
          automaticPartnerRelease,
          eligiblePartnerCount: null,
        }),
      )
      .mockResolvedValueOnce(json({ automaticPartnerRelease: false, eligiblePartnerCount: null }));
    render(<PrintSettings />);
    await screen.findByDisplayValue('0');
    expect(screen.getByText(/Backlog count unavailable. Refresh before enabling./)).toBeVisible();
    const toggle = screen.getByRole('checkbox', {
      name: /Automatically email assigned print partners/,
    });
    if (automaticPartnerRelease) {
      expect(toggle).toBeEnabled();
      fireEvent.click(toggle);
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Save settings' }));
      });
      expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toMatchObject({
        automaticPartnerRelease: false,
      });
    } else {
      expect(toggle).toBeDisabled();
    }
  },
);

it('saves an active printer and requires a fresh preview and inbox check before sending', async () => {
  const partner = { id: 'printer', name: 'South Spirit', email: 'printer@example.com' };
  const reviewedOrder = {
    ...manualOrder,
    review: { status: 'approved', deadline: null },
  };
  const assignedOrder = { ...reviewedOrder, partner };
  fetchMock.mockImplementation(async (url, init) => {
    if (url === '/api/admin/partners') {
      return json([
        { ...partner, type: 'printer', status: 'active' },
        {
          id: 'hidden',
          name: 'Hidden Printer',
          type: 'printer',
          status: 'hidden',
          email: 'hidden@example.com',
        },
      ]);
    }
    const { operation } = JSON.parse(init.body);
    if (operation === 'assignPrinter') return json(assignedOrder);
    if (operation === 'previewPrinter') {
      return json({
        toEmail: partner.email,
        subject: 'Print request',
        bodyText: 'One paperback to Street in Lisbon',
        previewId: 'secure-preview',
        files: ['cover.pdf', 'interior.pdf'],
      });
    }
    if (operation === 'sendPrinter') return json({ ...assignedOrder, status: 'manual_sent' });
    return json(reviewedOrder);
  });
  render(<PrintFulfillment ticketId={ticketId} ticketStatus="open" />);

  expect(await screen.findByText('An image is below 300 PPI.')).toBeInTheDocument();
  expect(screen.getByText('Street')).toBeInTheDocument();
  expect(await screen.findByRole('option', { name: 'South Spirit' })).toBeInTheDocument();
  expect(screen.queryByRole('option', { name: 'Hidden Printer' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole('combobox', { name: 'Printer' }), {
    target: { value: partner.id },
  });
  expect(screen.queryByRole('button', { name: 'Preview printer email' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Save printer' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Preview printer email' }));
  expect(await screen.findByText('One paperback to Street in Lisbon')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Urgent release options' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Send print request' })).toBeDisabled();
  fireEvent.click(screen.getByLabelText('I checked the inbox and reviewed proof version 3.'));
  expect(screen.getByRole('button', { name: 'Send print request' })).toBeEnabled();

  fireEvent.change(screen.getByLabelText('Additional message to printer'), {
    target: { value: 'Handle with care.' },
  });
  expect(screen.queryByRole('button', { name: 'Send print request' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Preview printer email' }));
  await screen.findByText('One paperback to Street in Lisbon');
  fireEvent.click(screen.getByLabelText('I checked the inbox and reviewed proof version 3.'));
  fireEvent.click(screen.getByRole('button', { name: 'Send print request' }));
  expect(await screen.findByText(/The proof was sent to the printer/)).toBeInTheDocument();
  expect(
    fetchMock.mock.calls.filter(
      ([, init]) => init?.body && JSON.parse(init.body).operation === 'sendPrinter',
    ),
  ).toHaveLength(1);
});

it('keeps pickup and shipping drafts separate and sends the exact body last previewed', async () => {
  const partner = { id: 'printer', name: 'South Spirit', email: 'printer@example.com' };
  const pickup = 'Podem avisar quando estiver pronto para recolha?\n\nObrigado,';
  const ship = 'Podem enviar para Rua da Escola, Lisboa?\n\nObrigado,';
  const assignedOrder = {
    ...manualOrder,
    partner,
    printerEmailDefaults: { pickup, ship, deliveryMethod: 'pickup' },
  };
  fetchMock.mockImplementation(async (url, init) => {
    if (url === '/api/admin/partners') {
      return json([{ ...partner, status: 'active', type: 'printer' }]);
    }
    const { operation, bodyText, subject } = JSON.parse(init.body);
    if (operation === 'previewPrinter') {
      return json({
        toEmail: partner.email,
        subject,
        bodyText,
        previewId: 'secure-preview',
        files: ['cover.pdf', 'interior.pdf'],
      });
    }
    if (operation === 'sendPrinter') return json({ ...assignedOrder, status: 'manual_sent' });
    return json(assignedOrder);
  });
  render(<PrintFulfillment ticketId={ticketId} ticketStatus="open" />);

  const body = await screen.findByRole('textbox', { name: 'Email body' });
  const edit = '  Vamos recolher na sexta-feira.\n\nObrigado,\n';
  const shipEdit = 'Enviar para a Rua da Escola, Lisboa.\n\nObrigado,';
  expect(screen.getByRole('radio', { name: 'Pickup' })).toBeChecked();
  expect(body).toHaveValue(pickup);
  fireEvent.change(body, { target: { value: edit } });
  fireEvent.click(screen.getByRole('button', { name: 'Preview printer email' }));
  expect(
    await screen.findByText('Gmail appends the configured signature when sending.'),
  ).toBeVisible();

  fireEvent.click(screen.getByRole('radio', { name: 'Ship to customer' }));
  expect(body).toHaveValue(ship);
  expect(screen.queryByRole('button', { name: 'Send print request' })).not.toBeInTheDocument();
  fireEvent.change(body, { target: { value: '  \n' } });
  expect(screen.getByRole('button', { name: 'Preview printer email' })).toBeDisabled();
  fireEvent.change(body, { target: { value: shipEdit } });
  fireEvent.click(screen.getByRole('button', { name: 'Preview printer email' }));
  await screen.findByRole('button', { name: 'Send print request' });
  fireEvent.click(screen.getByRole('radio', { name: 'Pickup' }));
  expect(body).toHaveValue(edit);
  fireEvent.click(screen.getByRole('button', { name: 'Preview printer email' }));
  const send = await screen.findByRole('button', { name: 'Send print request' });
  expect(send).toBeDisabled();
  fireEvent.click(screen.getByLabelText('I checked the inbox and reviewed proof version 3.'));
  fireEvent.click(send);

  expect(await screen.findByText(/The proof was sent to the printer/)).toBeVisible();
  const commands = fetchMock.mock.calls
    .filter(([, init]) => init?.body)
    .map(([, init]) => JSON.parse(init.body));
  expect(commands).toEqual([
    expect.objectContaining({ operation: 'get' }),
    expect.objectContaining({
      operation: 'previewPrinter',
      deliveryMethod: 'pickup',
      bodyText: edit,
    }),
    expect.objectContaining({
      operation: 'previewPrinter',
      deliveryMethod: 'ship',
      bodyText: shipEdit,
    }),
    expect.objectContaining({
      operation: 'previewPrinter',
      deliveryMethod: 'pickup',
      bodyText: edit,
    }),
    expect.objectContaining({
      operation: 'sendPrinter',
      deliveryMethod: 'pickup',
      bodyText: edit,
      checkedInbox: true,
      previewId: 'secure-preview',
    }),
  ]);
});

describe('urgent printer release', () => {
  const partner = { id: 'printer', name: 'South Spirit', email: 'printer@example.com' };
  const pendingOrder = {
    ...manualOrder,
    partner,
    orderOrigin: 'customer',
    review: { status: 'awaiting_response', deadline: '2026-12-16T00:00:00Z' },
  };
  const preview = {
    toEmail: partner.email,
    subject: 'Print request',
    bodyText: 'One paperback to Street in Lisbon',
    previewId: 'secure-preview',
    files: ['cover.pdf', 'interior.pdf'],
  };

  const onDispatched = jest.fn();
  function setup(overrides: object = {}) {
    onDispatched.mockClear();
    const order = { ...pendingOrder, ...overrides };
    fetchMock.mockImplementation(async (url, init) => {
      if (url === '/api/admin/partners') {
        return json([{ ...partner, status: 'active', type: 'printer' }]);
      }
      const { operation } = JSON.parse(init.body);
      if (operation === 'previewPrinter') return json(preview);
      if (operation === 'sendPrinter') return json({ ...order, status: 'manual_sent' });
      return json(order);
    });
    render(
      <PrintFulfillment ticketId={ticketId} ticketStatus="open" onDispatched={onDispatched} />,
    );
  }

  it('requires a current email preview, an inbox check and a reason to release early', async () => {
    setup();
    expect(
      await screen.findByText(/Standard sending opens when the purchaser approves/),
    ).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Urgent release options' }),
    ).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Preview printer email' }));

    const standardSend = await screen.findByRole('button', { name: 'Send print request' });
    expect(standardSend).toBeDisabled();
    expect(standardSend).toHaveAccessibleDescription(/Standard sending opens/);
    expect(
      screen.queryByRole('button', { name: 'Send urgent print request' }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Urgent release options' }));

    expect(screen.getByText(/The printer may start production immediately/)).toBeVisible();
    const send = screen.getByRole('button', { name: 'Send urgent print request' });
    const reason = screen.getByLabelText(/Reason for urgent release/);
    expect(send).toBeDisabled();
    fireEvent.change(reason, { target: { value: '  Too short  ' } });
    fireEvent.click(screen.getByLabelText('I checked the inbox and reviewed proof version 3.'));
    expect(send).toBeDisabled();
    fireEvent.change(reason, { target: { value: '  Meet the agreed deadline.  ' } });
    expect(standardSend).toBeDisabled();
    expect(send).toBeEnabled();
    fireEvent.click(send);

    expect(await screen.findByText(/The proof was sent to the printer/)).toBeVisible();
    expect(onDispatched).toHaveBeenCalledTimes(1);
    const sent = fetchMock.mock.calls
      .filter(([, init]) => init?.body)
      .map(([, init]) => JSON.parse(init.body))
      .filter(({ operation }) => operation === 'sendPrinter');
    expect(sent).toEqual([
      expect.objectContaining({
        checkedInbox: true,
        previewId: preview.previewId,
        proofVersion: 3,
        urgentReason: 'Meet the agreed deadline.',
      }),
    ]);
  });

  it.each([
    ['the proof is undelivered', { proof: { ...manualOrder.proof, sentAt: null } }],
    ['the purchaser objected', { review: { status: 'objection' } }],
    ['the order is held', { status: 'held', holdReason: 'Shipping address issue' }],
    [
      'an unresolved issue exists for this proof',
      {
        reviewIssues: [
          {
            id: 'review-issue-1',
            proofVersion: 3,
            reason: 'The purchaser requested a correction.',
            reportedAt: '2026-12-15T10:00:00.000Z',
            urgency: 'hold',
          },
        ],
      },
    ],
    ['the order is a staff proof', { proofOnly: true, orderOrigin: 'staff_proof' }],
  ])('does not disclose urgent release if %s', async (_label, overrides) => {
    setup(overrides);
    fireEvent.click(await screen.findByRole('button', { name: 'Preview printer email' }));
    await screen.findByRole('button', { name: 'Send print request' });
    expect(
      screen.queryByRole('button', { name: 'Urgent release options' }),
    ).not.toBeInTheDocument();
  });
});

it('allows assigning a printer during active preparation without exposing release or proof edits', async () => {
  const partner = { id: 'printer', name: 'South Spirit', email: 'printer@example.com' };
  const preparing = { ...manualOrder, status: 'preparing' };
  fetchMock.mockImplementation(async (url, init) => {
    if (url === '/api/admin/partners') {
      return json([{ ...partner, type: 'printer', status: 'active' }]);
    }
    const { operation } = JSON.parse(init.body);
    return json(operation === 'assignPrinter' ? { ...preparing, partner } : preparing);
  });

  render(<PrintFulfillment ticketId={ticketId} ticketStatus="in_progress" />);
  await screen.findByRole('option', { name: 'South Spirit' });
  fireEvent.change(screen.getByRole('combobox', { name: 'Printer' }), {
    target: { value: partner.id },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save printer' }));
  expect(await screen.findByText('Printer South Spirit')).toBeVisible();
  expect(fetchMock).toHaveBeenCalledWith(
    '/api/admin/print',
    expect.objectContaining({
      body: JSON.stringify({
        operation: 'assignPrinter',
        ticketId,
        partnerId: partner.id,
        proofVersion: 3,
      }),
    }),
  );
  expect(screen.queryByRole('button', { name: 'Preview printer email' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Send print request' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Revise proof' })).not.toBeInTheDocument();
});

it('links the sparse page and sends an acceptance bound to the displayed proof', async () => {
  const proofIdentity = 'e'.repeat(64);
  const sparse = {
    ...manualOrder,
    provider: 'lulu',
    status: 'manual_review',
    proof: {
      ...manualOrder.proof,
      qaPassed: false,
      issues: ['chapter_sparse_last_page'],
      proofIdentity,
      canAcceptLayout: true,
      canFixLayout: true,
      correction: { available: true, attempts: [], algorithm: 'spacing' },
      findings: [
        {
          code: 'chapter_sparse_last_page',
          severity: 'warning',
          chapterNumber: 1,
          nonEmptyLineCount: 2,
          pageNumbers: [10],
        },
      ],
    },
  };
  fetchMock.mockResolvedValueOnce(json(sparse)).mockResolvedValueOnce(
    json({
      ...sparse,
      status: 'pending',
      proof: {
        ...sparse.proof,
        layoutAccepted: { actor: 'admin@example.test', acceptedAt: '2026-12-15T10:00:00Z' },
      },
    }),
  );
  render(<PrintFulfillment ticketId={ticketId} ticketStatus="open" />);
  expect(
    await screen.findByText('Chapter 1 ends with just two lines on page 10.'),
  ).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'View page 10' })).toHaveAttribute(
    'href',
    'https://print.example/interior#page=10',
  );
  expect(screen.getByRole('button', { name: 'Fix automatically' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'Accept current layout' }));
  expect(await screen.findByText('Layout accepted for proof version 3.')).toBeInTheDocument();
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
    operation: 'acceptLayout',
    ticketId,
    proofVersion: 3,
    proofIdentity,
  });
});

it('links a critical cover finding to the cover and blocks both corrective actions', async () => {
  fetchMock.mockResolvedValue(
    json({
      ...quotedOrder,
      status: 'manual_review',
      proof: {
        ...quotedOrder.proof,
        qaPassed: false,
        proofIdentity: 'a'.repeat(64),
        canFixLayout: true,
        canAcceptLayout: true,
        findings: [{ code: 'cover_geometry_invalid', severity: 'critical', pageNumbers: [1] }],
      },
    }),
  );
  render(<PrintFulfillment ticketId={ticketId} ticketStatus="open" />);
  expect(
    await screen.findByText('The cover PDF has the wrong dimensions for this book.'),
  ).toBeVisible();
  expect(screen.getByRole('link', { name: 'View cover' })).toHaveAttribute(
    'href',
    'https://print.example/cover',
  );
  expect(screen.queryByRole('link', { name: 'View page 1' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Fix automatically' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Accept current layout' })).not.toBeInTheDocument();
});

it('shows missing chapter text before the font-size warning and requires a successful recheck before acceptance', async () => {
  const proofIdentity = 'e'.repeat(64);
  const fontSize = { code: 'inline_font_size_override', severity: 'warning', pageNumbers: [15] };
  const blocked = {
    ...quotedOrder,
    status: 'manual_review',
    proof: {
      ...quotedOrder.proof,
      qaPassed: false,
      proofIdentity,
      canRecheckLayout: true,
      findings: [
        fontSize,
        {
          code: 'chapter_content_missing',
          severity: 'critical',
          chapterNumber: 2,
          pageNumbers: [13, 18],
        },
      ],
    },
  };
  const verified = {
    ...blocked,
    proof: {
      ...blocked.proof,
      canRecheckLayout: false,
      canAcceptLayout: true,
      findings: [fontSize],
    },
  };
  fetchMock
    .mockResolvedValueOnce(json(blocked))
    .mockResolvedValueOnce(json(verified))
    .mockResolvedValueOnce(
      json({
        ...verified,
        status: 'pending',
        proof: {
          ...verified.proof,
          layoutAccepted: { actor: 'admin@example.test', acceptedAt: '2026-12-15T10:00:00Z' },
        },
      }),
    );

  render(<PrintFulfillment ticketId={ticketId} ticketStatus="open" />);

  const findings = within(
    await screen.findByRole('region', { name: 'Current proof' }),
  ).getAllByRole('listitem');
  expect(findings[0]).toHaveTextContent(
    'Blocks printing · The full text of chapter 2 could not be verified on pages 13–18.',
  );
  expect(findings[1]).toHaveTextContent(
    'Warning · Some chapter text uses a different font size on page 15.',
  );
  expect(screen.getByRole('link', { name: 'View page 13' })).toHaveAttribute(
    'href',
    'https://print.example/interior#page=13',
  );
  expect(screen.queryByRole('button', { name: 'Accept current layout' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Submit to Lulu' })).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Recheck current proof' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Accept current layout' }));
  expect(await screen.findByText('Layout accepted for proof version 3.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Submit to Lulu' })).not.toBeInTheDocument();
  expect(fetchMock.mock.calls.slice(1).map(([, request]) => JSON.parse(request.body))).toEqual([
    { operation: 'recheckLayout', ticketId, proofVersion: 3, proofIdentity },
    { operation: 'acceptLayout', ticketId, proofVersion: 3, proofIdentity },
  ]);
});

const forceAcceptOrder = {
  ...quotedOrder,
  adminOrder: false,
  status: 'manual_review',
  proof: {
    ...quotedOrder.proof,
    qaPassed: false,
    proofIdentity: 'e'.repeat(64),
    canRecheckLayout: true,
    canForceAcceptLayout: true,
    findings: [
      {
        code: 'chapter_content_missing',
        severity: 'critical',
        chapterNumber: 2,
        pageNumbers: [13, 18],
      },
    ],
  },
};

it('requires a visual review and internal justification before force accepting the displayed proof', async () => {
  const justification = 'Compared all of chapter 2 with the full manuscript.';
  fetchMock.mockResolvedValueOnce(json(forceAcceptOrder)).mockResolvedValueOnce(
    json({
      ...forceAcceptOrder,
      status: 'pending',
      proof: {
        ...forceAcceptOrder.proof,
        canForceAcceptLayout: false,
        layoutAccepted: {
          actor: 'admin@example.test',
          acceptedAt: '2026-12-15T10:00:00Z',
          method: 'forced',
          justification,
          visualReviewConfirmed: true,
        },
      },
    }),
  );
  render(<PrintFulfillment ticketId={ticketId} ticketStatus="open" />);

  const forceAccept = await screen.findByRole('button', { name: 'Force accept layout' });
  const reason = screen.getByLabelText('Justification (required, internal)');
  const confirmed = screen.getByLabelText(/I visually checked the complete affected chapters/);
  expect(forceAccept).toBeDisabled();
  expect(screen.getByRole('button', { name: 'Recheck current proof' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'Accept current layout' })).not.toBeInTheDocument();
  expect(screen.getByText(/purchaser receives the proof by email/)).toBeVisible();
  fireEvent.click(confirmed);
  expect(forceAccept).toBeDisabled();
  fireEvent.change(reason, { target: { value: '   ' } });
  expect(forceAccept).toBeDisabled();
  fireEvent.change(reason, { target: { value: ` ${justification} ` } });
  expect(forceAccept).toBeEnabled();
  fireEvent.click(confirmed);
  expect(forceAccept).toBeDisabled();
  fireEvent.click(confirmed);
  fireEvent.click(forceAccept);

  expect(await screen.findByText('Layout force accepted for proof version 3.')).toBeVisible();
  const proof = within(screen.getByRole('region', { name: 'Current proof' }));
  expect(proof.getByText('Accepted by visual review')).toBeVisible();
  expect(proof.getByText(justification)).toBeVisible();
  expect(proof.getByText('Visually reviewed by admin@example.test.')).toBeVisible();
  expect(screen.queryByRole('button', { name: 'Submit to Lulu' })).not.toBeInTheDocument();
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
    operation: 'forceAcceptLayout',
    ticketId,
    proofVersion: 3,
    proofIdentity: forceAcceptOrder.proof.proofIdentity,
    justification,
    visualReviewConfirmed: true,
  });
});

it.each([
  { ...forceAcceptOrder, proof: { ...forceAcceptOrder.proof, canForceAcceptLayout: false } },
  { ...forceAcceptOrder, proof: { ...forceAcceptOrder.proof, coverUrl: null } },
  {
    ...forceAcceptOrder,
    proof: {
      ...forceAcceptOrder.proof,
      findings: [
        ...forceAcceptOrder.proof.findings,
        { code: 'cover_geometry_invalid', severity: 'critical' },
      ],
    },
  },
  { ...forceAcceptOrder, status: 'held', holdReason: 'Purchaser objection' },
])('hides force acceptance on ineligible proof %#', async (order) => {
  fetchMock.mockResolvedValueOnce(json(order));
  render(<PrintFulfillment ticketId={ticketId} ticketStatus="open" />);
  await screen.findByRole('region', { name: 'Current proof' });
  expect(screen.queryByRole('button', { name: 'Force accept layout' })).not.toBeInTheDocument();
});

it('requires a fresh visual confirmation and justification after a proof identity conflict', async () => {
  fetchMock
    .mockResolvedValueOnce(json(forceAcceptOrder))
    .mockResolvedValueOnce({
      ok: false,
      status: 409,
      json: async () => ({ error: 'The current proof changed' }),
    })
    .mockResolvedValueOnce(
      json({
        ...forceAcceptOrder,
        proof: { ...forceAcceptOrder.proof, proofIdentity: 'd'.repeat(64) },
      }),
    );
  render(<PrintFulfillment ticketId={ticketId} ticketStatus="open" />);
  const button = await screen.findByRole('button', { name: 'Force accept layout' });
  fireEvent.click(screen.getByLabelText(/I visually checked the complete affected chapters/));
  fireEvent.change(screen.getByLabelText('Justification (required, internal)'), {
    target: { value: 'Compared the chapter.' },
  });
  await act(async () => fireEvent.click(button));
  expect(screen.getByRole('alert')).toHaveTextContent('The current proof changed');
  expect(
    screen.getByLabelText(/I visually checked the complete affected chapters/),
  ).not.toBeChecked();
  expect(screen.getByLabelText('Justification (required, internal)')).toHaveValue('');
  expect(screen.getByRole('button', { name: 'Force accept layout' })).toBeDisabled();
  expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toEqual({ operation: 'get', ticketId });
});

it.each(['lulu', 'manual'])(
  'requires a timed purchaser review for paid %s release',
  async (provider) => {
    fetchMock.mockResolvedValue(
      json({
        ...quotedOrder,
        provider,
        adminOrder: false,
        review: { status: 'staff_review', deadline: null },
        proof: { ...quotedOrder.proof, sentAt: '2026-12-15T10:00:00Z' },
      }),
    );
    render(<PrintFulfillment ticketId={ticketId} ticketStatus="open" />);
    expect(
      await screen.findByText(
        'Revise the proof to start a purchaser review period before release.',
      ),
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Submit to Lulu' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send print request' })).not.toBeInTheDocument();
  },
);

it('opens cancellation at the end without submitting and collapses per ticket', async () => {
  fetchMock.mockResolvedValue(json({ ...quotedOrder, canCancelBeforeDispatch: true }));
  const { rerender } = render(<PrintFulfillment ticketId={ticketId} ticketStatus="open" />);
  const disclosure = await screen.findByRole('button', { name: 'Cancel before printing' });
  const visibleButtons = screen.getAllByRole('button');
  expect(visibleButtons[visibleButtons.length - 1]).toBe(disclosure);
  expect(disclosure).toHaveAttribute('aria-expanded', 'false');
  expect(
    screen.queryByRole('button', { name: 'Cancel order before printing' }),
  ).not.toBeInTheDocument();
  fireEvent.click(disclosure);
  expect(disclosure).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByRole('button', { name: 'Cancel order before printing' })).toBeDisabled();
  expect(fetchMock).toHaveBeenCalledTimes(1);

  rerender(
    <PrintFulfillment ticketId="eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee" ticketStatus="open" />,
  );
  expect(disclosure).toHaveAttribute('aria-expanded', 'false');
  expect(
    screen.queryByRole('button', { name: 'Cancel order before printing' }),
  ).not.toBeInTheDocument();
});

it.each([null, 'A purchaser objection is on hold.'])(
  'only offers a square reissue for missing timed review when the order is editable (%s)',
  async (holdReason) => {
    const squareOrder = {
      ...quotedOrder,
      adminOrder: false,
      holdReason,
      binding: 'hardcover',
      review: { status: 'staff_review', deadline: null },
      proof: { ...quotedOrder.proof, sentAt: '2026-12-15T10:00:00Z' },
      squareEdition: {
        revision: ticketId,
        manifest: { key: 'key', generation: '1', sha256: 'a'.repeat(64), bytes: 512 },
      },
    };
    fetchMock.mockResolvedValue(json(squareOrder));
    render(<PrintFulfillment ticketId={ticketId} ticketStatus="open" />);
    await screen.findByText('Staff review required', { exact: false });
    if (holdReason) {
      expect(screen.queryByRole('button', { name: 'Revise proof' })).not.toBeInTheDocument();
    } else {
      const revise = screen.getByRole('button', { name: 'Revise proof' });
      await act(async () => {
        fireEvent.click(revise);
      });
      expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
        operation: 'revise',
        ticketId,
        proofVersion: 3,
      });
    }
  },
);

it('releases only the current square proof through Lulu after explicit review and quote confirmation', async () => {
  const squareOrder = {
    ...manualOrder,
    provider: 'lulu',
    binding: 'hardcover',
    maxEurPerCopy: 25,
    squareEdition: {
      revision: ticketId,
      manifest: { key: 'key', generation: '1', sha256: 'a'.repeat(64), bytes: 512 },
      podPackageId: '0850X0850FCPRECW080CW444MXX',
      luluEnvironment: 'sandbox',
    },
    proof: { ...manualOrder.proof, pageCount: 32, supplierValidated: true },
    quote: { shippingLevel: 'EXPRESS', totalEur: 20, perCopyEur: 20, confirmationId: ticketId },
  };
  fetchMock.mockResolvedValue(json(squareOrder));
  render(<PrintFulfillment ticketId={ticketId} ticketStatus="open" />);
  const release = await screen.findByRole('button', { name: 'Release square order to Lulu' });
  expect(release).toBeDisabled();
  expect(screen.queryByRole('button', { name: 'Select manual' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Prepare for manual printer' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Send print request' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByLabelText('I checked the inbox and reviewed proof version 3.'));
  fireEvent.change(screen.getByLabelText('Confirm total EUR'), { target: { value: '20' } });
  expect(release).toBeEnabled();
  await act(async () => {
    fireEvent.click(release);
  });
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
    operation: 'submit',
    ticketId,
    confirmationId: ticketId,
    checkedInbox: true,
    confirmedTotalEur: 20,
    proofVersion: 3,
  });
});

it.each(['lulu', 'manual'])(
  'blocks square Lulu actions while keeping manual fulfillment available (%s)',
  async (provider) => {
    const order = {
      ...manualOrder,
      provider,
      binding: 'hardcover',
      proofOnly: true,
      maxEurPerCopy: 25,
      squareLuluBlockReason: 'This edition is not approved for Lulu.',
      squareEdition: {
        revision: ticketId,
        manifest: { key: 'key', generation: '1', sha256: 'a'.repeat(64), bytes: 512 },
      },
      proof: { ...manualOrder.proof, supplierValidated: true },
      quote: { shippingLevel: 'EXPRESS', totalEur: 20, perCopyEur: 20, confirmationId: ticketId },
    };
    fetchMock.mockResolvedValue(json(order));
    render(<PrintFulfillment ticketId={ticketId} ticketStatus="open" />);
    expect(await screen.findByText(/This edition is not approved for Lulu\./)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Prepare for Lulu' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Prepare for manual printer' })).toBeEnabled();
    expect(
      screen.queryByRole('button', { name: 'Prepare proof and quote' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Submit one proof to Lulu' }),
    ).not.toBeInTheDocument();
  },
);

it('shows UNPAID operational alert and supports canceling a cancelable Lulu job', async () => {
  const unpaidOrder = {
    ...manualOrder,
    provider: 'lulu',
    status: 'submitted',
    vendor: {
      id: '7701',
      status: 'UNPAID',
      unpaid: true,
      cancelable: true,
      environment: 'sandbox',
      tracking: [],
      costs: { currency: 'EUR', total: 24.5, amountExclTax: '20.00', fees: [] },
    },
    quote: { shippingLevel: 'GROUND', totalEur: 24.5, perCopyEur: 24.5, confirmationId: ticketId },
  };
  const canceledOrder = {
    ...unpaidOrder,
    vendor: { ...unpaidOrder.vendor, status: 'CANCELED', unpaid: false, cancelable: false },
  };
  fetchMock.mockResolvedValueOnce(json(unpaidOrder)).mockResolvedValueOnce(json(canceledOrder));

  render(<PrintFulfillment ticketId={ticketId} ticketStatus="open" />);
  expect(
    await screen.findByText(
      /Check this existing job and its payment in the Lulu Developer Portal/i,
    ),
  ).toBeInTheDocument();
  expect(screen.queryByLabelText('Confirm total EUR')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Put on hold' })).not.toBeInTheDocument();
  const cancelBtn = screen.getByRole('button', { name: 'Cancel Lulu job' });
  expect(cancelBtn).toBeDisabled();
  fireEvent.change(screen.getByLabelText('Cancellation reason'), {
    target: { value: 'Fix shipping postcode' },
  });
  expect(cancelBtn).toBeEnabled();
  await act(async () => {
    fireEvent.click(cancelBtn);
  });
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
    operation: 'cancel',
    ticketId,
    reason: 'Fix shipping postcode',
  });
  expect(await screen.findByText(/Lulu order 7701: CANCELED/i)).toBeInTheDocument();
  expect(screen.getByRole('heading', { name: 'Cancellation follow-up' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'ticket comments' })).toHaveAttribute(
    'href',
    '#ticket-comments',
  );
  expect(screen.getByRole('button', { name: 'Refresh order' })).toBeEnabled();
  expect(screen.queryByRole('button', { name: 'Cancel Lulu job' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Prepare proof and quote' })).not.toBeInTheDocument();
  const history = screen.getByText('Details').closest('details');
  expect(history).toHaveTextContent('Support ticket statusopen');
  expect(history).toHaveTextContent('Mythoria fulfillment statussubmitted');
  expect(history).toHaveTextContent('Lulu job statusCANCELED');
});

it('allows multi-copy adminOrder Lulu submission without an emailed customer proof timestamp', async () => {
  const adminOrder = {
    ...manualOrder,
    provider: 'lulu',
    binding: 'hardcover',
    copies: 3,
    adminOrder: true,
    maxEurPerCopy: 30,
    proof: {
      ...manualOrder.proof,
      sentAt: null,
      normalizedPageCount: 34,
      coverDimensions: { width: 1368, height: 738 },
      supplierValidated: true,
    },
    quote: { shippingLevel: 'EXPRESS', totalEur: 60, perCopyEur: 20, confirmationId: ticketId },
  };
  fetchMock.mockResolvedValue(json(adminOrder));
  render(<PrintFulfillment ticketId={ticketId} ticketStatus="open" />);
  const submit = await screen.findByRole('button', { name: 'Submit to Lulu' });
  expect(submit).toBeDisabled();
  expect(screen.getByText(/Printer Lulu · Admin print order/i)).toBeInTheDocument();
  fireEvent.click(screen.getByLabelText('I reviewed admin proof version 3.'));
  fireEvent.change(screen.getByLabelText('Confirm total EUR'), { target: { value: '60' } });
  expect(submit).toBeEnabled();
});

it('offers reconciliation without preparing or releasing an uncertain Lulu order', async () => {
  const order = {
    ...manualOrder,
    provider: 'lulu',
    status: 'uncertain',
    quote: { shippingLevel: 'GROUND', totalEur: 24.5, perCopyEur: 24.5, confirmationId: ticketId },
  };
  fetchMock.mockResolvedValue(json(order));
  render(<PrintFulfillment ticketId={ticketId} ticketStatus="open" />);

  const reconcile = await screen.findByRole('button', { name: 'Reconcile with Lulu' });
  await act(async () => {
    fireEvent.click(reconcile);
  });
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ operation: 'reconcile', ticketId });
  expect(screen.queryByLabelText('Confirm total EUR')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Prepare proof and quote' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Select manual' })).not.toBeInTheDocument();
});

it('shows the current hold reason with correction controls and hides release', async () => {
  fetchMock.mockResolvedValueOnce(
    json({
      ...manualOrder,
      provider: 'lulu',
      status: 'held',
      holdReason: 'Customer reported a shipping issue.',
      quote: { shippingLevel: 'EXPRESS', totalEur: 20, perCopyEur: 20, confirmationId: ticketId },
    }),
  );
  render(<PrintFulfillment ticketId={ticketId} ticketStatus="in_progress" />);

  expect(await screen.findByText(/Customer reported a shipping issue/)).toBeInTheDocument();
  const edit = screen.getByText('Edit address');
  expect(edit.closest('details')).not.toHaveAttribute('open');
  fireEvent.click(edit);
  expect(screen.getByRole('heading', { name: 'Correct shipping address' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Clear hold' })).toBeEnabled();
  expect(screen.queryByLabelText('Confirm total EUR')).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Prepare proof and quote' })).not.toBeInTheDocument();
});

it('shows persisted Lulu shipment tracking on a resolved support ticket', async () => {
  fetchMock.mockResolvedValueOnce(
    json({
      ...manualOrder,
      provider: 'lulu',
      status: 'submitted',
      vendor: {
        id: '7702',
        status: 'SHIPPED',
        createdAt: '2026-11-24T12:00:00Z',
        tracking: ['https://carrier.example/path'],
        lines: [
          {
            id: '1',
            status: {
              name: 'SHIPPED',
              changed: '2026-11-25T12:00:00Z',
              messages: {
                tracking_urls: ['https://carrier.example/path', 'https://carrier.example/second'],
              },
            },
          },
        ],
      },
    }),
  );
  render(<PrintFulfillment ticketId={ticketId} ticketStatus="resolved" />);

  const links = await screen.findAllByRole('link', { name: /Shipment link/ });
  expect(links.map((link) => link.getAttribute('href'))).toEqual([
    'https://carrier.example/path',
    'https://carrier.example/second',
  ]);
  expect(screen.getByRole('button', { name: 'Refresh order' })).toBeEnabled();
  const history = screen.getByRole('heading', { name: 'Activity' }).closest('section');
  expect(screen.getByText('Delivery')).toHaveAttribute('aria-current', 'step');
  expect(history).toHaveTextContent('Lulu job created');
  expect(history).toHaveTextContent('Lulu line 1 changed to SHIPPED');
  expect(screen.queryByRole('button', { name: 'Submit to Lulu' })).not.toBeInTheDocument();
});

it('prioritizes unresolved feedback and confirms clearing a hold separately', async () => {
  const order = {
    ...manualOrder,
    title: 'Example book',
    proof: null,
    status: 'held',
    holdReason: 'Purchaser objection',
    review: { status: 'staff_review', deadline: null },
    reviewIssues: [
      {
        id: 'issue',
        proofVersion: 3,
        reason: 'Fix the cover',
        reportedAt: '2026-11-25',
        urgency: 'hold',
      },
    ],
  };
  fetchMock.mockImplementation(async (url) => json(url === '/api/admin/partners' ? [] : order));
  render(
    <PrintFulfillment
      ticketId={ticketId}
      ticketStatus="open"
      description={'User requested print for story ID: ' + ticketId}
      comments={[{ createdAt: '2026-11-26', content: 'Follow up', isInternal: true }]}
    />,
  );
  expect(await screen.findByRole('heading', { name: 'Example book' })).toBeVisible();
  expect(screen.queryByText(/User requested print/)).toBeNull();
  expect(screen.getByText('Customer review')).toHaveAttribute('aria-current', 'step');
  expect(screen.getByText(/Fix the cover/)).toBeVisible();
  expect(screen.getByText(/Printer & fulfillment/).closest('details')).not.toHaveAttribute('open');
  expect(screen.getByText('Internal note').closest('li')).toHaveTextContent('Follow up');
  expect(screen.getByRole('button', { name: 'Revise proof' })).toBeEnabled();
  const confirm = jest.spyOn(window, 'confirm').mockReturnValue(false);
  try {
    const count = fetchMock.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Clear hold' }));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(count);
    await act(async () =>
      fireEvent.click(screen.getByRole('button', { name: 'Mark feedback reviewed' })),
    );
    expect(JSON.parse(fetchMock.mock.calls[count][1].body)).toEqual({
      operation: 'resolveProofIssue',
      ticketId,
      issueId: 'issue',
    });
    expect(fetchMock).toHaveBeenCalledTimes(count + 1);
  } finally {
    confirm.mockRestore();
  }
});

it('retries missing previews with a read only and keeps the available PDF', async () => {
  fetchMock
    .mockResolvedValueOnce(
      json({ ...quotedOrder, proof: { ...quotedOrder.proof, coverUrl: null } }),
    )
    .mockResolvedValueOnce(json(quotedOrder));
  render(<PrintFulfillment ticketId={ticketId} ticketStatus="open" />);
  expect(await screen.findByText(/cover PDF preview is unavailable/)).toBeVisible();
  expect(screen.getByRole('link', { name: 'Interior proof' })).toBeVisible();
  expect(screen.queryByRole('link', { name: 'Cover proof' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Retry PDF previews' }));
  expect(await screen.findByRole('link', { name: 'Cover proof' })).toBeVisible();
  expect(fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body))).toEqual([
    { operation: 'get', ticketId },
    { operation: 'get', ticketId },
  ]);
});
