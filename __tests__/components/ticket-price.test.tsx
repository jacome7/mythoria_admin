import { fireEvent, render, screen } from '@testing-library/react';
import { getMythoriaDb } from '@/db';
import { printPurchase, withPrintPurchases } from '@/services/ticket-print-purchases';
import { TicketPrice } from '@/components/TicketPrice';
import TicketsPage from '@/app/tickets/page';

jest.mock('@/db', () => ({ getMythoriaDb: jest.fn() }));
jest.mock('@/lib/hooks/useAdminAuth', () => ({
  useAdminAuth: () => ({ session: { user: {} }, loading: false }),
}));
const mockPush = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: mockPush }) }));

const row = {
  ticketId: 'ticket-1234',
  requestId: 'request',
  authorId: 'user',
  faster: false,
  credits: 0,
  direct: true,
  copies: 1,
  chapters: '8',
  format: 'softcover',
  deliveryCents: '0',
  total: 3100,
  stripe: 3100,
  wallet: 0,
  refunded: 0,
};
const ticket = {
  id: row.ticketId,
  category: 'print_request',
  userId: 'user',
  metadata: { printRequestId: 'request' },
  status: 'open',
  subject: 'New print',
  createdAt: '2026-12-16T10:36:47Z',
};
const originalFetch = global.fetch;
afterEach(() => {
  global.fetch = originalFetch;
});

it('matches only the linked ticket and explains the captured price for eight chapters', async () => {
  const execute = jest.fn().mockResolvedValue({ rows: [row] });
  jest.mocked(getMythoriaDb).mockReturnValue({ execute } as never);
  const result = await withPrintPurchases([
    ticket,
    { ...ticket, userId: 'other' },
    { ...ticket, id: 'ticket-4567' },
  ]);
  expect(execute).toHaveBeenCalledTimes(1);
  expect(result[0]).toHaveProperty('printPurchase', printPurchase(row));
  expect(result[1]).not.toHaveProperty('printPurchase');
  expect(result[2]).not.toHaveProperty('printPurchase');
  render(<TicketPrice purchase={printPurchase(row)} />);
  expect(screen.getByText('Customer paid €31.00')).toBeVisible();
  expect(screen.getByText('€27.00')).toBeVisible();
  expect(screen.getByText('Extra chapters · 4 × €1.00')).toBeVisible();
  expect(screen.getByText('€4.00')).toBeVisible();
  expect(screen.getByText('Included')).toBeVisible();
});

it('highlights faster shipping once for two copies, expanding without opening the ticket', async () => {
  const purchase = printPurchase({
    ...row,
    faster: true,
    deliveryCents: '900',
    copies: 2,
    total: 6200,
    wallet: 1000,
    stripe: 5200,
  });
  global.fetch = jest.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ data: [{ ...ticket, printPurchase: purchase }] }),
  });
  render(<TicketsPage />);
  expect(await screen.findByText('Faster delivery', { selector: 'span' })).toBeVisible();
  fireEvent.click(screen.getByText('Customer paid €62.00'));
  expect(mockPush).not.toHaveBeenCalled();
  expect(screen.getByText('€9.00')).toBeVisible();
  expect(screen.getByText('€8.00')).toBeVisible();
  expect(screen.getByText('€52.00')).toBeVisible();
  expect(screen.getByText('€10.00')).toBeVisible();
});

it('never invents charges for square books, historical prices or credit orders', () => {
  expect(
    printPurchase({ ...row, format: 'square', total: 3900, stripe: 3900 }).payment?.items
      ?.chapterCost,
  ).toBe(0);
  expect(printPurchase({ ...row, total: 3200, stripe: 3200 }).payment?.items).toBeUndefined();
  render(
    <TicketPrice purchase={printPurchase({ ...row, direct: false, total: null, credits: 34 })} />,
  );
  expect(screen.getByText('Paid · 34 legacy credits')).toBeVisible();
  expect(screen.queryByText(/€/)).toBeNull();
});
