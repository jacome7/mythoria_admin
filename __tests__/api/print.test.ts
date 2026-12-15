/** @jest-environment node */
import { POST } from '@/app/api/admin/print/route';
import { authenticateAdmin } from '@/lib/api-helpers';
import { logAdminAudit } from '@/lib/audit';
import { TicketService } from '@/lib/ticketing/service';
import { callPrintDomain, PrintDomainError } from '@/services/print';

jest.mock('@/lib/api-helpers', () => ({ authenticateAdmin: jest.fn() }));
jest.mock('@/lib/audit', () => ({ logAdminAudit: jest.fn() }));
jest.mock('@/lib/ticketing/service', () => ({ TicketService: { getTicketById: jest.fn() } }));
jest.mock('@/services/print', () => ({
  callPrintDomain: jest.fn(),
  PrintDomainError: class PrintDomainError extends Error {
    constructor(
      public status: number,
      message: string,
    ) {
      super(message);
    }
  },
}));

const id = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const printId = 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
const confirmationId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const req = (body: unknown) =>
  new Request('http://localhost/api/admin/print', { method: 'POST', body: JSON.stringify(body) });
beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(authenticateAdmin).mockResolvedValue({ email: 'admin@mythoria.pt' });
  jest.mocked(TicketService.getTicketById).mockResolvedValue({
    id,
    category: 'print_request',
    status: 'open',
    metadata: { printRequestId: printId },
  } as never);
  jest.mocked(callPrintDomain).mockResolvedValue({ status: 'proof_ready' });
});

it('uses the configured Admin origin when Cloud Run supplies an internal request URL', async () => {
  const adminOrigin = 'https://admin.example.com';
  const env = jest.replaceProperty(process, 'env', { ...process.env, NEXTAUTH_URL: adminOrigin });
  const request = (origin: string) =>
    new Request('http://localhost:8080/api/admin/print', {
      method: 'POST',
      headers: { origin },
      body: JSON.stringify({ operation: 'getConfig' }),
    });

  try {
    expect((await POST(request(adminOrigin))).status).toBe(200);
    expect((await POST(request('http://localhost:8080'))).status).toBe(403);
    expect(callPrintDomain).toHaveBeenCalledTimes(1);
  } finally {
    env.restore();
  }
});

it('requires explicit inbox and quote confirmation before submitting', async () => {
  const response = await POST(
    req({
      operation: 'submit',
      ticketId: id,
      confirmationId,
      checkedInbox: false,
      confirmedTotalEur: 12,
    }),
  );
  expect(response.status).toBe(400);
  expect(callPrintDomain).not.toHaveBeenCalled();
});

it.each([
  ['selectShipping', { shippingLevel: 'EXPRESS' }],
  ['refreshShipping', {}],
] as const)(
  'forwards %s only with the linked ticket and current quote version',
  async (operation, extra) => {
    const input = { ticketId: id, confirmationId, proofVersion: 3, ...extra };
    expect((await POST(req({ operation, ...input, proofVersion: undefined }))).status).toBe(400);
    expect(callPrintDomain).not.toHaveBeenCalled();
    expect((await POST(req({ operation, ...input, printRequestId: 'forged' }))).status).toBe(200);
    expect(callPrintDomain).toHaveBeenCalledWith(
      operation,
      { printRequestId: printId, ...input },
      'admin@mythoria.pt',
    );
    expect(logAdminAudit).toHaveBeenCalledWith(
      expect.objectContaining({ action: `print.${operation}`, entityId: id }),
    );
  },
);

it('rechecks only a versioned proof for the linked open ticket and audits the command', async () => {
  const command = {
    operation: 'recheckLayout',
    ticketId: id,
    proofVersion: 3,
    proofIdentity: 'a'.repeat(64),
  };
  expect((await POST(req({ ...command, proofIdentity: undefined }))).status).toBe(400);
  jest.mocked(TicketService.getTicketById).mockResolvedValueOnce({
    id,
    category: 'print_request',
    status: 'closed',
    metadata: { printRequestId: printId },
  } as never);
  expect((await POST(req(command))).status).toBe(409);
  expect(callPrintDomain).not.toHaveBeenCalled();

  expect((await POST(req({ ...command, printRequestId: 'forged' }))).status).toBe(200);
  expect(callPrintDomain).toHaveBeenCalledWith(
    'recheckLayout',
    {
      ticketId: id,
      printRequestId: printId,
      proofVersion: 3,
      proofIdentity: command.proofIdentity,
    },
    'admin@mythoria.pt',
  );
  expect(logAdminAudit).toHaveBeenCalledWith(
    expect.objectContaining({
      action: 'print.recheckLayout',
      entityId: id,
      metadata: { proofVersion: 3, proofIdentity: command.proofIdentity },
    }),
  );
});

it('requires explicit customer confirmation before correcting an address', async () => {
  const response = await POST(
    req({
      operation: 'correctShipping',
      ticketId: id,
      customerConfirmed: false,
      shippingAddress: {
        name: 'A',
        street1: '1 Road',
        city: 'Lisbon',
        postcode: '1000',
        country_code: 'PT',
        phone_number: '123',
        email: 'a@example.com',
      },
    }),
  );
  expect(response.status).toBe(400);
  expect(callPrintDomain).not.toHaveBeenCalled();
});

it('uses the server-side ticket link and audits the submission', async () => {
  const response = await POST(
    req({
      operation: 'submit',
      ticketId: id,
      printRequestId: 'forged',
      confirmationId,
      checkedInbox: true,
      confirmedTotalEur: 12,
    }),
  );
  expect(response.status).toBe(200);
  expect(callPrintDomain).toHaveBeenCalledWith(
    'submit',
    {
      ticketId: id,
      printRequestId: printId,
      confirmationId,
      checkedInbox: true,
      confirmedTotalEur: 12,
    },
    'admin@mythoria.pt',
  );
  expect(logAdminAudit).toHaveBeenCalledWith(
    expect.objectContaining({ action: 'print.submit', entityId: id }),
  );
});

it('audits the old and new revisions of a square edition correction using the linked ticket', async () => {
  const correction = {
    operation: 'correctSquareEdition',
    ticketId: id,
    expectedRevision: printId,
    correctedRevision: confirmationId,
    reason: 'Correct a spelling mistake',
  };
  expect((await POST(req(correction))).status).toBe(200);
  expect(callPrintDomain).toHaveBeenCalledWith(
    'correctSquareEdition',
    {
      ticketId: id,
      printRequestId: printId,
      expectedRevision: printId,
      correctedRevision: confirmationId,
      reason: correction.reason,
    },
    'admin@mythoria.pt',
  );
  expect(logAdminAudit).toHaveBeenCalledWith(
    expect.objectContaining({
      action: 'print.correctSquareEdition',
      entityId: id,
      metadata: {
        previousRevision: printId,
        correctedRevision: confirmationId,
        reason: correction.reason,
      },
    }),
  );
});

it('rejects a cross-origin request before sending any print command', async () => {
  const response = await POST(
    new Request('http://localhost/api/admin/print', {
      method: 'POST',
      headers: { origin: 'https://another-site.example' },
      body: JSON.stringify({ operation: 'getConfig' }),
    }),
  );
  expect(response.status).toBe(403);
  expect(callPrintDomain).not.toHaveBeenCalled();
});

it('rejects mutations on resolved tickets and propagates domain conflicts', async () => {
  jest.mocked(TicketService.getTicketById).mockResolvedValueOnce({
    id,
    category: 'print_request',
    status: 'resolved',
    metadata: { printRequestId: printId },
  } as never);
  expect((await POST(req({ operation: 'prepare', ticketId: id }))).status).toBe(409);
  jest
    .mocked(callPrintDomain)
    .mockRejectedValueOnce(new PrintDomainError(409, 'Already submitted'));
  expect((await POST(req({ operation: 'prepare', ticketId: id }))).status).toBe(409);
});

it('updates fulfillment settings and audits the successful before and after', async () => {
  const before = { defaultProvider: 'none', maxEurPerCopy: 5 };
  const after = { defaultProvider: 'lulu', maxEurPerCopy: 7 };
  jest
    .mocked(callPrintDomain)
    .mockReset()
    .mockResolvedValueOnce(before)
    .mockResolvedValueOnce(after);
  const response = await POST(
    req({ operation: 'setConfig', defaultProvider: 'lulu', maxEurPerCopy: 7 }),
  );
  expect(response.status).toBe(200);
  expect(callPrintDomain).toHaveBeenLastCalledWith(
    'setConfig',
    { defaultProvider: 'lulu', maxEurPerCopy: 7 },
    'admin@mythoria.pt',
  );
  expect(logAdminAudit).toHaveBeenCalledWith(
    expect.objectContaining({
      action: 'print.settings_updated',
      actorEmail: 'admin@mythoria.pt',
      metadata: expect.objectContaining({
        outcome: 'success',
        previous: expect.objectContaining(before),
        current: expect.objectContaining(after),
      }),
    }),
  );
});

it.each([null, 18])('rejects legacy hardcover credit writes (%s)', async (hardcoverCredits) => {
  jest.mocked(callPrintDomain).mockClear();
  const response = await POST(
    req({ operation: 'setConfig', defaultProvider: 'none', maxEurPerCopy: 5, hardcoverCredits }),
  );
  expect(response.status).toBe(400);
  expect(callPrintDomain).not.toHaveBeenCalled();
});

it('forwards cancel with reason and prepare with runImmediately while auditing cancel', async () => {
  expect(
    (
      await POST(
        req({
          operation: 'prepare',
          ticketId: id,
          runImmediately: true,
        }),
      )
    ).status,
  ).toBe(200);
  expect(callPrintDomain).toHaveBeenCalledWith(
    'prepare',
    { ticketId: id, printRequestId: printId, runImmediately: true },
    'admin@mythoria.pt',
  );

  expect(
    (
      await POST(
        req({
          operation: 'cancel',
          ticketId: id,
          reason: 'Customer requested cancellation',
        }),
      )
    ).status,
  ).toBe(200);
  expect(callPrintDomain).toHaveBeenLastCalledWith(
    'cancel',
    { ticketId: id, printRequestId: printId, reason: 'Customer requested cancellation' },
    'admin@mythoria.pt',
  );
  expect(logAdminAudit).toHaveBeenCalledWith(
    expect.objectContaining({
      action: 'print.cancel',
      entityId: id,
      metadata: { reason: 'Customer requested cancellation' },
    }),
  );
});
