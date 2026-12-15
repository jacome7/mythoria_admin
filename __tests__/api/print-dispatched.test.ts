/** @jest-environment node */
import { drizzle } from 'drizzle-orm/pg-proxy';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/tickets/print-dispatched/route';
import { authenticateRequest } from '@/lib/auth/middleware';
import { getBackofficeDb, getMythoriaDb } from '@/db';

jest.mock('@/lib/auth/middleware', () => ({ authenticateRequest: jest.fn() }));
jest.mock('@/db', () => ({ getBackofficeDb: jest.fn(), getMythoriaDb: jest.fn() }));

const ticketId = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const printRequestId = 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
const send = () =>
  POST(
    new NextRequest('http://localhost/api/tickets/print-dispatched', {
      method: 'POST',
      body: JSON.stringify({ ticketId, printRequestId }),
    }),
  );
const query = jest.fn();
const update = jest.fn();

beforeEach(() => {
  jest.resetAllMocks();
  jest.mocked(authenticateRequest).mockResolvedValue({ success: true, source: 'api-key' });
  (getMythoriaDb as jest.Mock).mockReturnValue(drizzle(query));
  (getBackofficeDb as jest.Mock).mockReturnValue(drizzle(update));
});

it('rejects browser credentials', async () => {
  jest.mocked(authenticateRequest).mockResolvedValue({ success: true, source: 'session' });
  expect((await send()).status).toBe(403);
  expect(query).not.toHaveBeenCalled();
});

it.each([
  ['manual_sent', 'manual', 'sent', undefined],
  ['submitted', 'lulu', 'CREATED', 'production'],
])('only moves a linked open ticket once for %s', async (status, provider, state, environment) => {
  query.mockResolvedValue({
    rows: [[status, provider, { id: '123', status: state, environment }]],
  });
  update.mockResolvedValueOnce({ rows: [[ticketId]] }).mockResolvedValueOnce({ rows: [] });
  expect(await (await send()).json()).toEqual({ updated: true });
  expect(query.mock.calls[0][1]).toEqual([printRequestId, ticketId, 1]);
  const [sql, params] = update.mock.calls[0];
  expect(sql).toContain('"tickets"."status" =');
  expect(sql).toContain("->>'printRequestId'");
  expect(params).toEqual([
    'in_progress',
    expect.any(String),
    ticketId,
    'print_request',
    'open',
    printRequestId,
  ]);
  expect(await (await send()).json()).toEqual({ updated: false });
});

it.each([
  ['manual_uncertain', 'manual', 'uncertain', undefined],
  ['manual_dispatching', 'manual', 'sending', undefined],
  ['submitted', 'lulu', 'CREATED', 'sandbox'],
  ['submitted', 'lulu', 'REJECTED', 'production'],
  ['submitted', 'lulu', 'PAYMENT_FAILED', 'production'],
])('ignores %s with vendor state %s %s', async (status, provider, state, environment) => {
  query.mockResolvedValue({
    rows: [[status, provider, { id: '123', status: state, environment }]],
  });
  expect((await send()).status).toBe(409);
  expect(update).not.toHaveBeenCalled();
});
