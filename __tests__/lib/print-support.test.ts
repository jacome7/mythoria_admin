import { getBackofficeDb } from '@/db';
import { adminAuditEvents } from '@/db/schema/admin-audit';
import { ticketComments, tickets } from '@/db/schema/tickets';
import { callPrintDomain, PrintDomainError } from '@/services/print';
import { recordPrintSupportRequest } from '@/services/print-support';
import { lookupCustomerPrintOrder } from '@/services/print-support-lookup';

jest.mock('@/db', () => ({ getBackofficeDb: jest.fn() }));
jest.mock('@/services/print', () => ({
  ...jest.requireActual('@/services/print'),
  callPrintDomain: jest.fn(),
}));
jest.mock('@/services/print-support-lookup', () => ({
  ...jest.requireActual('@/services/print-support-lookup'),
  lookupCustomerPrintOrder: jest.fn(),
}));

const actor = 'print-support';
const ticketId = '0262db15-62c2-497e-bbfa-dbbb1fee9515';
const handoffId = '0262db15-62c2-497e-bbfa-dbbb1fee9516';
const printRequestId = 'c65c9168-0aca-4323-8604-e2fbb098099a';
const request = {
  orderReference: 'C65C9168',
  sourceMessageId: '19b27ae46989b72f',
  senderEmail: ' Customer@Example.com ',
  receivedAt: '2026-12-03T13:00:00+01:00',
  requestType: 'proof_objection',
  proofVersion: 2,
} as const;

const order: NonNullable<Awaited<ReturnType<typeof lookupCustomerPrintOrder>>> = {
  printRequestId,
  ticketId,
  orderNumber: 'C65C9168',
  orderUrl: 'https://mythoria.pt/en-US/print-orders/c65c9168-0aca-4323-8604-e2fbb098099a',
  product: 'a5',
  binding: 'paperback',
  copies: 1,
  deliveryPriority: 'normal',
  fasterDeliveryCredits: 0,
  status: 'proof_ready',
  requestedAt: '2026-12-02T12:00:00.000Z',
  updatedAt: '2026-12-02T12:00:00.000Z',
  proof: { version: 2, state: 'available', sentAt: '2026-12-02T12:00:00.000Z' },
  tracking: [],
};

function setup(ticketStatus: 'open' | 'closed' = 'open') {
  const audits: { action: string; metadata: unknown }[] = [];
  const notes: unknown[] = [];
  const handoffs: unknown[] = [];
  const updates: unknown[] = [];
  const tx = {
    execute: jest.fn(),
    select: (fields: Record<string, unknown>) => ({
      from: (table: unknown) => ({
        where: () =>
          table === adminAuditEvents
            ? Promise.resolve([...audits])
            : {
                for: async () => [
                  { id: ticketId, status: fields.id || !handoffs.length ? ticketStatus : 'open' },
                ],
              },
      }),
    }),
    insert: (table: unknown) => ({
      values: (value: { action: string; metadata: unknown }) => {
        if (table === adminAuditEvents) audits.push(value);
        if (table === ticketComments) notes.push(value);
        if (table === tickets) {
          handoffs.push(value);
          return { returning: async () => [{ id: handoffId }] };
        }
        return Promise.resolve();
      },
    }),
    update: () => ({
      set: (value: unknown) => {
        updates.push(value);
        return { where: async () => undefined };
      },
    }),
  };
  const db = { ...tx, transaction: async (run: (transaction: typeof tx) => unknown) => run(tx) };
  jest.mocked(getBackofficeDb).mockReturnValue(db as unknown as ReturnType<typeof getBackofficeDb>);
  jest.mocked(lookupCustomerPrintOrder).mockResolvedValue(order);
  return { audits, notes, handoffs, updates };
}

beforeEach(() => jest.clearAllMocks());

test('links an objection, records agent provenance and resumes a timed-out hold without applying twice', async () => {
  const { audits, notes, handoffs, updates } = setup();
  jest
    .mocked(callPrintDomain)
    .mockRejectedValueOnce(new PrintDomainError(502, 'Print service request failed'))
    .mockResolvedValueOnce({ outcome: 'hold_applied', proofVersion: 2, duplicate: true });

  await expect(recordPrintSupportRequest(request, actor)).rejects.toThrow(
    'Print service request failed',
  );
  expect(notes).toEqual([
    expect.objectContaining({
      ticketId,
      isInternal: true,
      body: expect.stringContaining(request.sourceMessageId),
    }),
  ]);
  expect(updates).toContainEqual(expect.objectContaining({ priority: 'high' }));
  expect(audits).toHaveLength(1);
  expect(audits[0].metadata).toMatchObject({ provenance: 'ops_center_reported' });

  await expect(recordPrintSupportRequest(request, actor)).resolves.toMatchObject({
    outcome: 'hold_applied',
    duplicate: false,
    ticketId,
  });
  await expect(recordPrintSupportRequest(request, actor)).resolves.toMatchObject({
    outcome: 'hold_applied',
    duplicate: true,
    ticketId,
  });
  expect(callPrintDomain).toHaveBeenCalledTimes(2);
  expect(jest.mocked(callPrintDomain).mock.calls[0]).toEqual(
    jest.mocked(callPrintDomain).mock.calls[1],
  );
  expect(callPrintDomain).toHaveBeenCalledWith(
    'recordProofReply',
    {
      printRequestId,
      ticketId,
      proofVersion: 2,
      disposition: 'objection',
      messageId: request.sourceMessageId,
      receivedAt: '2026-12-03T12:00:00.000Z',
      senderEmail: 'customer@example.com',
    },
    'print-support@mcp.mythoria.invalid',
  );
  expect(lookupCustomerPrintOrder).toHaveBeenCalledTimes(1);
  expect(audits).toHaveLength(2);
  expect(notes).toHaveLength(2);
  expect(handoffs).toHaveLength(0);
  expect(JSON.stringify({ notes, audits })).not.toContain('customer@example.com');
});

test('keeps compound requests on one intake and picks a protective action over approval', async () => {
  const { notes } = setup();
  jest.mocked(callPrintDomain).mockResolvedValue({ outcome: 'hold_applied' });
  await expect(
    recordPrintSupportRequest(
      {
        ...request,
        proofVersion: 1,
        requestType: 'proof_approval',
        additionalRequestTypes: ['refund', 'cancellation', 'proof_objection'],
      },
      actor,
    ),
  ).resolves.toMatchObject({ outcome: 'hold_applied' });
  expect(callPrintDomain).toHaveBeenCalledWith(
    'recordProofReply',
    expect.objectContaining({ disposition: 'cancellation', proofVersion: order.proof.version }),
    expect.any(String),
  );
  expect(notes[0]).toEqual(
    expect.objectContaining({ body: expect.stringContaining('Refund request') }),
  );
  await expect(
    recordPrintSupportRequest(
      {
        ...request,
        proofVersion: 1,
        requestType: 'refund',
        additionalRequestTypes: ['proof_objection', 'proof_approval', 'cancellation'],
      },
      actor,
    ),
  ).resolves.toMatchObject({ duplicate: true });
  await expect(
    recordPrintSupportRequest({ ...request, requestType: 'other' }, actor),
  ).resolves.toEqual({
    outcome: 'message_conflict',
  });
  expect(callPrintDomain).toHaveBeenCalledTimes(1);
});

test('records approval as correspondence, including when a proof version is missing', async () => {
  const { audits, notes, updates } = setup();
  jest.mocked(callPrintDomain).mockResolvedValueOnce({ outcome: 'evidence_only' });
  await expect(
    recordPrintSupportRequest({ ...request, requestType: 'proof_approval' }, actor),
  ).resolves.toMatchObject({ outcome: 'recorded', ticketId });
  expect(callPrintDomain).toHaveBeenCalledWith(
    'recordProofReply',
    expect.objectContaining({ disposition: 'approval' }),
    expect.any(String),
  );
  expect(audits[0].metadata).toMatchObject({ provenance: 'ops_center_reported' });
  expect(notes).toHaveLength(1);
  expect(updates[0]).not.toHaveProperty('priority');

  jest.mocked(callPrintDomain).mockReset();
  setup();
  await expect(
    recordPrintSupportRequest(
      { ...request, requestType: 'proof_approval', proofVersion: undefined },
      actor,
    ),
  ).resolves.toMatchObject({ outcome: 'recorded', ticketId });
  expect(callPrintDomain).not.toHaveBeenCalled();
});

test.each(['proof_changed', 'fulfillment_locked'])(
  'keeps a late acknowledgment on the original closed ticket (%s)',
  async (reason) => {
    const { handoffs, notes } = setup('closed');
    jest.mocked(callPrintDomain).mockResolvedValueOnce({ outcome: 'triage', reason });
    await expect(
      recordPrintSupportRequest({ ...request, requestType: 'proof_approval' }, actor),
    ).resolves.toMatchObject({ outcome: 'recorded', ticketId });
    expect(notes).toHaveLength(1);
    expect(handoffs).toHaveLength(0);
  },
);

test('hands an unmatched request to staff without attaching a different order or echoing sender email', async () => {
  const { notes, handoffs } = setup();
  jest.mocked(lookupCustomerPrintOrder).mockResolvedValue(null);
  await expect(recordPrintSupportRequest(request, actor)).resolves.toMatchObject({
    outcome: 'handed_off',
    ticketId: handoffId,
  });
  expect(notes).toHaveLength(0);
  expect(callPrintDomain).not.toHaveBeenCalled();
  expect(handoffs).toEqual([
    expect.objectContaining({
      category: 'other',
      priority: 'high',
      description: expect.stringContaining(request.sourceMessageId),
    }),
  ]);
  expect(JSON.stringify(handoffs)).not.toContain(request.orderReference);
  expect(JSON.stringify(handoffs)).not.toContain('example.com');
});

test('puts post-release objections on a new open, urgent staff ticket when the order ticket is closed', async () => {
  const { notes, handoffs } = setup('closed');
  jest
    .mocked(callPrintDomain)
    .mockResolvedValue({ outcome: 'triage', reason: 'fulfillment_locked' });
  await expect(recordPrintSupportRequest(request, actor)).resolves.toMatchObject({
    outcome: 'staff_review',
    ticketId: handoffId,
    reason: 'fulfillment_locked',
  });
  expect(handoffs).toEqual([
    expect.objectContaining({ priority: 'high', description: expect.stringContaining(ticketId) }),
  ]);
  expect(notes).toEqual([
    expect.objectContaining({
      ticketId,
      isInternal: true,
      body: expect.stringContaining(handoffId),
    }),
    expect.objectContaining({
      ticketId: handoffId,
      isInternal: true,
      body: expect.stringContaining('fulfillment stage requires staff action'),
    }),
  ]);
});
