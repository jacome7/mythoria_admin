import type { PrintOrderQueueRow } from '@/lib/print-order-queue';
import { sql } from 'drizzle-orm';
import { getMythoriaDb } from '@/db';

type PurchaseRow = {
  ticketId: string;
  requestId: string;
  authorId: string;
  faster: boolean;
  credits: number;
  direct: boolean;
  copies: number;
  chapters: string | null;
  format: string | null;
  deliveryCents: string | null;
  total: number | null;
  stripe: number | null;
  wallet: number | null;
  refunded: number | null;
};

// December 2026 checkout rates in cents. Only itemize when the captured
// purchase agrees with this tariff. Never substitute the live printer quote.
const rates = {
  softcover: [2700, 1800],
  hardcover: [3800, 2900],
  square: [3900, 2800],
} as const;

function breakdown(row: PurchaseRow) {
  const { format, copies, chapters, deliveryCents, faster } = row;
  if (format !== 'softcover' && format !== 'hardcover' && format !== 'square') return;
  if (
    !chapters ||
    !/^\d+$/.test(chapters) ||
    copies < 1 ||
    deliveryCents !== (faster ? '900' : '0')
  )
    return;
  const [first, additional] = rates[format];
  const extraChapters = format === 'square' ? 0 : Math.max(0, Number(chapters) - 4);
  const extraCopies = copies - 1;
  const delivery = Number(deliveryCents);
  const chapterCost = extraChapters * copies * 100;
  if (first + extraCopies * additional + chapterCost + delivery !== row.total) return;
  return {
    format,
    chapters: Number(chapters),
    first,
    extraCopies,
    additional,
    extraChapters,
    copies,
    chapterCost,
    delivery,
  };
}

export function printPurchase(row: PurchaseRow) {
  const { faster, total, stripe, wallet, refunded, credits } = row;
  if (total !== null && stripe !== null && wallet !== null && total === stripe + wallet) {
    return { faster, payment: { total, stripe, wallet, refunded, items: breakdown(row) } };
  }
  return { faster, credits: !row.direct && credits > 0 ? credits : undefined };
}

export type PrintPurchase = ReturnType<typeof printPurchase>;

type Ticket = { id: string; category: string; userId: string | null; metadata: unknown };

export async function withPrintPurchases<T extends Ticket | PrintOrderQueueRow>(tickets: T[]) {
  const links = new Map<string, string>();
  for (const ticket of tickets) {
    if ('ticketId' in ticket) {
      if (ticket.purpose === 'customer' && ticket.printRequestId)
        links.set(ticket.ticketId, ticket.printRequestId);
      continue;
    }
    if (ticket.category !== 'print_request' || !ticket.userId) continue;
    try {
      const metadata =
        typeof ticket.metadata === 'string' ? JSON.parse(ticket.metadata) : ticket.metadata;
      if (typeof metadata?.printRequestId !== 'string') continue;
      links.set(ticket.id, metadata.printRequestId);
    } catch {
      continue;
    }
  }
  if (!links.size) return tickets;
  try {
    const ids = sql.join(
      Array.from(links.keys(), (id) => sql`${id}::uuid`),
      sql`, `,
    );
    const { rows } = await getMythoriaDb().execute<PurchaseRow>(sql`
      SELECT f.ticket_id AS "ticketId", p.id AS "requestId", p.author_id AS "authorId",
        coalesce(p.printing_options->>'deliveryPriority' = 'faster',false) AS faster,
        f.credits_spent AS credits, f.copies, p.printing_options->>'chapterCount' AS chapters,
        p.printing_options->>'fasterDeliveryCents' AS "deliveryCents",
        p.printing_options->>'directOrderId' IS NOT NULL AS direct,
        d.options->>'format' AS format, d.price_cents AS total, d.stripe_cents AS stripe,
        d.wallet_cents AS wallet, d.refunded_cents AS refunded
      FROM print_fulfillments f
      JOIN print_requests p ON p.id=f.print_request_id AND p.author_id=f.author_id
      LEFT JOIN direct_orders d ON d.id::text=p.printing_options->>'directOrderId'
        AND d.action_id=p.id AND d.author_id=p.author_id AND d.target_id=p.story_id
        AND d.product='print' AND d.captured_at IS NOT NULL AND d.status IN ('consumed','refunded')
      WHERE f.ticket_id IN (${ids}) AND p.printing_options->>'adminPrintOrder' IS NULL
        AND p.printing_options->>'staffProofRevision' IS NULL
    `);
    const orders = new Map(rows.map((row) => [row.ticketId, row]));
    return tickets.map((ticket) => {
      const id = 'ticketId' in ticket ? ticket.ticketId : ticket.id;
      const row = orders.get(id);
      if (!row || ('userId' in ticket && row.authorId !== ticket.userId)) return ticket;
      if (links.get(id) !== row.requestId) return ticket;
      return { ...ticket, printPurchase: printPurchase(row) };
    });
  } catch {
    console.error('ticket_print_purchase_lookup_failed', { count: links.size });
    return tickets;
  }
}
