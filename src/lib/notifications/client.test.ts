/** @jest-environment node */
import { notificationClient } from './client';

describe('notification client event identity', () => {
  it('reads the webhook service outcome instead of the transport success flag', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        success: true,
        correlationId: 'request-1',
        result: {
          success: false,
          data: { deliveryStatus: 'failed' },
          error: { message: 'Provider rejected the email' },
        },
      }),
    });
    expect(
      await notificationClient.sendEmail({
        recipients: ['reader@example.com'],
        template: 'ticket-created',
        variables: {},
      }),
    ).toMatchObject({
      success: false,
      deliveryStatus: 'failed',
      error: 'Provider rejected the email',
    });
  });

  it('preserves pending delivery from the actual webhook response envelope', async () => {
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        success: true,
        correlationId: 'request-1',
        result: { success: true, data: { id: 'delivery-1', deliveryStatus: 'pending' } },
      }),
    });
    expect(
      await notificationClient.sendEmail({
        recipients: ['reader@example.com'],
        template: 'ticket-created',
        variables: {},
      }),
    ).toMatchObject({ success: true, messageId: 'delivery-1', deliveryStatus: 'pending' });
  });

  it('keeps ticket status retries stable while allowing later status events', async () => {
    const ticket = {
      id: 'ticket-1',
      subject: 'Help',
      type: 'support',
      priority: 'normal',
      status: 'resolved',
      updatedAt: '2026-11-04T12:00:00.000Z',
    };
    await notificationClient.sendTicketStatusUpdateNotification(
      'reader@example.com',
      'Reader',
      ticket,
      'open',
    );
    await notificationClient.sendTicketStatusUpdateNotification(
      'reader@example.com',
      'Reader',
      ticket,
      'open',
    );
    await notificationClient.sendTicketStatusUpdateNotification(
      'reader@example.com',
      'Reader',
      { ...ticket, status: 'closed', updatedAt: '2026-11-04T12:01:00.000Z' },
      'resolved',
    );
    const keys = fetchMock.mock.calls.map((call) => call[1].headers['Idempotency-Key']);
    expect(keys[0]).toBe('ticket-status-updated:ticket-1:2026-11-04T12:00:00.000Z');
    expect(keys[1]).toBe(keys[0]);
    expect(keys[2]).not.toBe(keys[0]);
  });
  const fetchMock = jest.fn();
  beforeEach(() => {
    fetchMock.mockReset().mockResolvedValue({
      ok: true,
      json: async () => ({ success: true, data: { deliveryStatus: 'pending' } }),
    });
    global.fetch = fetchMock;
  });
  it('sends only euro cents with a stable event and locale per grant', async () => {
    const base = {
      email: 'reader@example.com',
      name: 'Reader',
      preferredLocale: 'pt-PT',
      amountCents: 250,
      authorId: 'author-1',
    };
    for (const entityId of ['first', 'first', 'second'])
      await notificationClient.sendBalanceGrantNotification({ ...base, entityId });
    expect(fetchMock.mock.calls.map((call) => call[1].headers['Idempotency-Key'])).toEqual([
      'balance-grant:first',
      'balance-grant:first',
      'balance-grant:second',
    ]);
    const payload = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(payload.variables).toEqual({ amountCents: 250 });
    expect(payload.recipients[0].language).toBe('pt-PT');
  });
  it('uses one correlation ID and a stable event key, with distinct fallback calls', async () => {
    const payload = {
      recipients: ['reader@example.com'],
      template: 'ticket-created',
      variables: {},
      entityId: 'ticket-1',
    };
    await notificationClient.sendEmail(payload);
    await notificationClient.sendEmail(payload);
    await notificationClient.sendEmail({ ...payload, entityId: undefined });
    await notificationClient.sendEmail({ ...payload, entityId: undefined });
    const bodies = fetchMock.mock.calls.map((call) => JSON.parse(call[1].body));
    expect(bodies[0].correlationId).toBe('ticket-created:ticket-1');
    expect(bodies[0].data.correlationId).toBe(bodies[0].correlationId);
    expect(bodies[1].correlationId).toBe(bodies[0].correlationId);
    expect(bodies[2].correlationId).not.toBe(bodies[3].correlationId);
  });
});
