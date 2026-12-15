/** @jest-environment node */
import { NextRequest } from 'next/server';
import { POST as retiredLegacyDispatch } from '@/app/api/admin/stories/[storyId]/request-print/route';
import { POST } from '@/app/api/tickets/print-dispatch-eligibility/route';
import { authenticateAdmin } from '@/lib/api-helpers';
import { authenticateRequest } from '@/lib/auth/middleware';
import { TicketService } from '@/lib/ticketing/service';

jest.mock('@/lib/api-helpers', () => ({ authenticateAdmin: jest.fn() }));
jest.mock('@/lib/auth/middleware', () => ({ authenticateRequest: jest.fn() }));
jest.mock('@/lib/ticketing/service', () => ({ TicketService: { getTicketById: jest.fn() } }));

const ticketId = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const printRequestId = 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
const req = () =>
  new NextRequest('http://localhost/api/tickets/print-dispatch-eligibility', {
    method: 'POST',
    body: JSON.stringify({ ticketId, printRequestId }),
  });

beforeEach(() => {
  jest.clearAllMocks();
  jest.mocked(authenticateAdmin).mockResolvedValue({ email: 'admin@mythoria.pt' });
  jest.mocked(authenticateRequest).mockResolvedValue({ success: true, source: 'api-key' });
});

it('redirects cached legacy send clients to the original ticket upgrade flow', async () => {
  const response = await retiredLegacyDispatch(req());
  expect(response.status).toBe(410);
  expect((await response.json()).error).toMatch('Upgrade this print ticket');
});

it('requires service authentication for the eligibility check', async () => {
  jest.mocked(authenticateRequest).mockResolvedValue({ success: true, source: 'session' });
  expect((await POST(req())).status).toBe(403);
  expect(TicketService.getTicketById).not.toHaveBeenCalled();
});

it.each([
  ['open', printRequestId, true],
  ['in_progress', printRequestId, true],
  ['resolved', printRequestId, false],
  ['closed', printRequestId, false],
  ['open', 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', false],
  ['open', undefined, false],
])(
  'checks release eligibility for %s and matching fulfillment %s',
  async (status, linked, eligible) => {
    jest.mocked(TicketService.getTicketById).mockResolvedValue({
      category: 'print_request',
      status,
      metadata: { printRequestId: linked },
    } as never);
    const response = await POST(req());
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(await response.json()).toEqual({ eligible });
  },
);
