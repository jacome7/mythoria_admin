/** @jest-environment node */
import { POST as retiredManualDispatch } from '@/app/api/admin/print/manual/route';
import { POST } from '@/app/api/admin/print/route';
import { authenticateAdmin } from '@/lib/api-helpers';
import { logAdminAudit } from '@/lib/audit';
import { TicketService } from '@/lib/ticketing/service';
import { callPrintDomain } from '@/services/print';

jest.mock('@/lib/api-helpers', () => ({ authenticateAdmin: jest.fn() }));
jest.mock('@/lib/audit', () => ({ logAdminAudit: jest.fn() }));
jest.mock('@/lib/ticketing/service', () => ({ TicketService: { getTicketById: jest.fn() } }));
jest.mock('@/services/print', () => ({ callPrintDomain: jest.fn() }));

const ticketId = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const printRequestId = 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
const partnerId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const previewId = 'd'.repeat(64);
const reservationId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const request = (operation: string, input: object = {}) =>
  new Request('http://localhost/api/admin/print', {
    method: 'POST',
    body: JSON.stringify({ ticketId, operation, ...input }),
  });
const draft = { proofVersion: 3, subject: 'Print', bodyText: '' };
const setTicket = (status: string) =>
  jest.mocked(TicketService.getTicketById).mockResolvedValue({
    id: ticketId,
    category: 'print_request',
    status,
    metadata: { printRequestId },
  } as never);

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(authenticateAdmin).mockResolvedValue({ email: 'admin@mythoria.pt' });
  setTicket('open');
  jest.mocked(callPrintDomain).mockResolvedValue({ status: 'manual_uncertain' });
});

it.each([
  ['acceptLayout', { proofVersion: 3, proofIdentity: 'a'.repeat(64) }],
  ['fixLayout', { proofVersion: 3, proofIdentity: 'a'.repeat(64) }],
  ['assignPrinter', { proofVersion: 3, partnerId }],
  ['verifyPrinter', { reservationId }],
  ['retryPrinter', { reservationId, verifiedNotSent: true, reason: 'Confirmed with the printer.' }],
])('forwards %s to the linked order and audits the actor', async (operation, input) => {
  expect((await POST(request(operation, { ...input, printRequestId: 'forged' }))).status).toBe(200);
  expect(callPrintDomain).toHaveBeenCalledWith(
    operation,
    { ...input, ticketId, printRequestId },
    'admin@mythoria.pt',
  );
  expect(logAdminAudit).toHaveBeenCalledWith(
    expect.objectContaining({ action: `print.${operation}`, actorEmail: 'admin@mythoria.pt' }),
  );
});

it('previews without a send, then only accepts a pinned preview with the inbox confirmation', async () => {
  const preview = {
    ...draft,
    toEmail: 'printer@example.test',
    previewId,
    files: ['cover.pdf', 'interior.pdf'],
  };
  jest.mocked(callPrintDomain).mockResolvedValueOnce(preview);
  const response = await POST(request('previewPrinter', draft));
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(await response.json()).toEqual({ data: preview });
  expect(logAdminAudit).not.toHaveBeenCalled();
  expect((await POST(request('sendPrinter', { ...draft, checkedInbox: true }))).status).toBe(400);
  expect(
    (await POST(request('sendPrinter', { ...draft, previewId, checkedInbox: false }))).status,
  ).toBe(400);
  expect(callPrintDomain).toHaveBeenCalledTimes(1);

  const delivery = await POST(request('sendPrinter', { ...draft, previewId, checkedInbox: true }));
  expect(await delivery.json()).toEqual({ data: { status: 'manual_uncertain' } });
  expect(callPrintDomain).toHaveBeenLastCalledWith(
    'sendPrinter',
    { ...draft, ticketId, printRequestId, previewId, checkedInbox: true },
    'admin@mythoria.pt',
  );
});

it('forwards the trimmed urgent reason with the authenticated actor and records it in the audit', async () => {
  const urgentReason = 'Meet the agreed deadline.';
  const result = await POST(
    request('sendPrinter', {
      ...draft,
      previewId,
      checkedInbox: true,
      urgentReason: `  ${urgentReason}  `,
      actor: 'forged@example.test',
    }),
  );
  expect(result.status).toBe(200);
  expect(callPrintDomain).toHaveBeenCalledWith(
    'sendPrinter',
    { ...draft, ticketId, printRequestId, previewId, checkedInbox: true, urgentReason },
    'admin@mythoria.pt',
  );
  expect(logAdminAudit).toHaveBeenCalledWith({
    action: 'print.sendPrinter',
    actorEmail: 'admin@mythoria.pt',
    entityType: 'print',
    entityId: ticketId,
    metadata: { proofVersion: draft.proofVersion, urgentReason },
  });
});

it.each(['previewPrinter', 'sendPrinter'])(
  'forwards the full edited body and selected delivery method for %s',
  async (operation) => {
    const bodyText = '  Vamos recolher na gráfica.\n\nObrigado,\n';
    const approval = operation === 'sendPrinter' ? { previewId, checkedInbox: true } : {};
    const input = { ...draft, bodyText, deliveryMethod: 'pickup', ...approval };
    expect((await POST(request(operation, input))).status).toBe(200);
    expect(callPrintDomain).toHaveBeenCalledWith(
      operation,
      { ...input, ticketId, printRequestId },
      'admin@mythoria.pt',
    );
  },
);

it('rejects a blank full body or unrecognized delivery method', async () => {
  expect(
    (await POST(request('previewPrinter', { ...draft, deliveryMethod: 'ship', bodyText: ' \n ' })))
      .status,
  ).toBe(400);
  expect(
    (
      await POST(
        request('previewPrinter', { ...draft, deliveryMethod: 'unknown', bodyText: 'Hello' }),
      )
    ).status,
  ).toBe(400);
  expect(callPrintDomain).not.toHaveBeenCalled();
});

it.each([
  { urgentReason: '   Too short   ' },
  { urgentReason: 'x'.repeat(501) },
  { urgentReason: null },
  { urgentReason: 'Meet the agreed deadline.', checkedInbox: false },
  { urgentReason: 'Meet the agreed deadline.', previewId: undefined },
])('rejects invalid urgent dispatch input %# without calling the print service', async (input) => {
  expect(
    (await POST(request('sendPrinter', { ...draft, previewId, checkedInbox: true, ...input })))
      .status,
  ).toBe(400);
  expect(callPrintDomain).not.toHaveBeenCalled();
  expect(logAdminAudit).not.toHaveBeenCalled();
});

it('only lets closed orders verify an existing delivery', async () => {
  setTicket('closed');
  expect(
    (await POST(request('sendPrinter', { ...draft, previewId, checkedInbox: true }))).status,
  ).toBe(409);
  expect(
    (
      await POST(
        request('sendPrinter', {
          ...draft,
          previewId,
          checkedInbox: true,
          urgentReason: 'Meet the agreed deadline.',
        }),
      )
    ).status,
  ).toBe(409);
  expect(
    (
      await POST(
        request('retryPrinter', { reservationId, verifiedNotSent: true, reason: 'Verified.' }),
      )
    ).status,
  ).toBe(409);
  expect((await POST(request('verifyPrinter', { reservationId }))).status).toBe(200);
  expect(callPrintDomain).toHaveBeenCalledTimes(1);
});

it('revises only the proof version displayed on the ticket', async () => {
  expect((await POST(request('revise'))).status).toBe(400);
  expect((await POST(request('revise', { proofVersion: 3 }))).status).toBe(200);
  expect(callPrintDomain).toHaveBeenCalledWith(
    'revise',
    { ticketId, printRequestId, proofVersion: 3 },
    'admin@mythoria.pt',
  );
});

it('retires the direct paid email route so cached clients must reload', async () => {
  expect((await retiredManualDispatch(request('sendPrinter'))).status).toBe(410);
  expect(callPrintDomain).not.toHaveBeenCalled();
});
