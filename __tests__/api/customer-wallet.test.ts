/** @jest-environment node */
import { POST } from '@/app/api/admin/direct-payments/route';
import { POST as retired } from '@/app/api/admin/users/[id]/assign-credits/route';
import { authenticateAdmin } from '@/lib/api-helpers';
import { getPrintIdTokenClient } from '@/services/print';
import { logAdminAudit } from '@/lib/audit';
import { adminService } from '@/db/services';
import { notificationClient } from '@/lib/notifications/client';
jest.mock('@/db', () => ({}));
jest.mock('@/db/services', () => ({ adminService: { getUserById: jest.fn() } }));
jest.mock('@/lib/notifications/client', () => ({
  notificationClient: { sendBalanceGrantNotification: jest.fn() },
}));
jest.mock('@/lib/api-helpers', () => ({ authenticateAdmin: jest.fn() }));
jest.mock('@/lib/audit', () => ({ logAdminAudit: jest.fn() }));
jest.mock('@/services/print', () => ({ getPrintIdTokenClient: jest.fn() }));
const request = jest.fn();
const grant = {
  operation: 'grant',
  authorId: crypto.randomUUID(),
  requestKey: crypto.randomUUID(),
  amountCents: 250,
  reason: 'Customer compensation · private note',
};
const receipt = { ok: true, entryId: crypto.randomUUID(), amountCents: grant.amountCents };
const send = (data: object = grant, origin = 'http://localhost:3001') =>
  POST(
    new Request('http://localhost:3001/api/admin/direct-payments', {
      method: 'POST',
      headers: { origin },
      body: JSON.stringify(data),
    }),
  );
const env = process.env;
beforeEach(() => {
  process.env = {
    ...env,
    WEBAPP_URL: 'http://localhost:3000',
    NEXTAUTH_URL: 'http://localhost:3001',
    PRINT_INTERNAL_AUDIENCE: 'local',
    DIRECT_PAYMENTS_ENABLED: 'true',
  };
  jest.resetAllMocks();
  (authenticateAdmin as jest.Mock).mockResolvedValue({ email: 'operator@example.com' });
  (getPrintIdTokenClient as jest.Mock).mockResolvedValue({ request });
  request.mockResolvedValue({ data: receipt });
  (adminService.getUserById as jest.Mock).mockResolvedValue({
    email: 'reader@example.com',
    displayName: 'Reader',
    preferredLocale: 'fr-FR',
  });
  (notificationClient.sendBalanceGrantNotification as jest.Mock).mockResolvedValue({
    success: true,
    deliveryStatus: 'sent',
  });
});
afterEach(() => {
  process.env = env;
});
it('audits both sides and sends only the confirmed amount to the verified customer', async () => {
  expect(await (await send()).json()).toEqual({ ...receipt, notification: 'sent' });
  expect(logAdminAudit).toHaveBeenNthCalledWith(
    1,
    expect.objectContaining({
      action: 'payment.grant.requested',
      actorEmail: 'operator@example.com',
      entityId: grant.authorId,
      metadata: expect.objectContaining({
        reason: grant.reason,
        requestKey: grant.requestKey,
        amountCents: 250,
      }),
    }),
    true,
  );
  expect(request).toHaveBeenCalledWith(expect.objectContaining({ data: grant, retry: false }));
  expect(notificationClient.sendBalanceGrantNotification).toHaveBeenCalledWith({
    authorId: grant.authorId,
    email: 'reader@example.com',
    name: 'Reader',
    preferredLocale: 'fr-FR',
    amountCents: 250,
    entityId: receipt.entryId,
  });
  expect(logAdminAudit).toHaveBeenCalledTimes(3);
});
it.each([0, -1, 100001, 1.1, '12', null])('rejects invalid amount %p', async (amountCents) => {
  expect((await send({ ...grant, amountCents })).status).toBe(400);
  expect(request).not.toHaveBeenCalled();
});
it('rejects forged recipients, missing reasons, missing keys and untrusted origins', async () => {
  for (const patch of [
    { email: 'other@example.com' },
    { reason: '   ' },
    { requestKey: undefined },
    { authorId: 'bad' },
  ])
    expect((await send({ ...grant, ...patch })).status).toBe(400);
  expect((await send(grant, 'https://external.invalid')).status).toBe(403);
  expect(request).not.toHaveBeenCalled();
});
it('fails closed on missing audit, authorisation or disabled grants and never reopens legacy writes', async () => {
  (logAdminAudit as jest.Mock).mockRejectedValueOnce(new Error());
  expect((await send()).status).toBe(503);
  process.env.DIRECT_PAYMENTS_ENABLED = 'false';
  expect((await send()).status).toBe(409);
  expect((await retired()).status).toBe(410);
  (authenticateAdmin as jest.Mock).mockResolvedValue({
    error: new Response(null, { status: 401 }),
  });
  expect((await send()).status).toBe(401);
  expect((await retired()).status).toBe(401);
  expect(request).not.toHaveBeenCalled();
});
it('keeps unconfirmed mutations separate from email failures', async () => {
  request.mockRejectedValueOnce(new Error());
  expect((await send()).status).toBe(502);
  expect(notificationClient.sendBalanceGrantNotification).not.toHaveBeenCalled();
  (notificationClient.sendBalanceGrantNotification as jest.Mock).mockRejectedValueOnce(new Error());
  expect(await (await send()).json()).toEqual({ ...receipt, notification: 'unknown' });
  expect(request).toHaveBeenCalledTimes(2);
});

it('looks up the exact request without submitting or sending a notification', async () => {
  const { authorId, requestKey } = grant;
  const status = { applied: true, entryId: receipt.entryId, amountCents: grant.amountCents };
  request.mockResolvedValue({ data: status });
  expect(await (await send({ operation: 'grantStatus', authorId, requestKey })).json()).toEqual(
    status,
  );
  expect(logAdminAudit).not.toHaveBeenCalled();
  expect(notificationClient.sendBalanceGrantNotification).not.toHaveBeenCalled();
});

it('recovers email for a verified grant while new grants are paused', async () => {
  process.env.DIRECT_PAYMENTS_ENABLED = 'false';
  const { authorId, requestKey, amountCents } = grant;
  const status = { applied: true, entryId: receipt.entryId, amountCents };
  request.mockResolvedValue({ data: status });
  const command = { operation: 'grantStatus', authorId, requestKey };

  expect(await (await send({ ...command, notifyAmountCents: amountCents + 1 })).json()).toEqual(
    status,
  );
  expect(notificationClient.sendBalanceGrantNotification).not.toHaveBeenCalled();
  expect(await (await send({ ...command, notifyAmountCents: amountCents })).json()).toEqual({
    ...status,
    notification: 'sent',
  });
  expect(request.mock.calls.map(([options]) => options.data)).toEqual([command, command]);
  expect(notificationClient.sendBalanceGrantNotification).toHaveBeenCalledWith(
    expect.objectContaining({ authorId, amountCents, entityId: receipt.entryId }),
  );
  expect(logAdminAudit).toHaveBeenCalledWith(
    expect.objectContaining({ action: 'payment.grant.notification', entityId: authorId }),
  );
});

it('treats a different amount on the same request as unconfirmed', async () => {
  request.mockResolvedValue({ data: { ...receipt, amountCents: 500 } });
  const response = await send();
  expect(response.status).toBe(502);
  expect(await response.json()).toMatchObject({ rejected: false });
  expect(notificationClient.sendBalanceGrantNotification).not.toHaveBeenCalled();
});
