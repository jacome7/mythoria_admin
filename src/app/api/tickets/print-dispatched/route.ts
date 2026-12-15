import { and, eq, sql } from 'drizzle-orm';
import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { getBackofficeDb, getMythoriaDb } from '@/db';
import { printFulfillmentsRead as orders } from '@/db/schema/print-costs';
import { tickets } from '@/db/schema/tickets';
import { authenticateRequest, unauthorizedResponse } from '@/lib/auth/middleware';

const linkage = z.object({
  ticketId: z.uuid().toLowerCase(),
  printRequestId: z.uuid().toLowerCase(),
});
const headers = { 'Cache-Control': 'private, no-store' };

export async function POST(request: NextRequest) {
  const actor = await authenticateRequest(request);
  if (!actor.success) return unauthorizedResponse(actor.error);
  if (actor.source !== 'api-key')
    return Response.json({ error: 'Forbidden' }, { status: 403, headers });
  const input = linkage.safeParse(await request.json().catch(() => null));
  if (!input.success)
    return Response.json({ error: 'Invalid ticket linkage' }, { status: 400, headers });
  const { ticketId, printRequestId } = input.data;
  try {
    const [order] = await getMythoriaDb()
      .select({ status: orders.status, provider: orders.provider, vendor: orders.vendor })
      .from(orders)
      .where(and(eq(orders.printRequestId, printRequestId), eq(orders.ticketId, ticketId)))
      .limit(1);
    const vendor = z
      .object({
        id: z.string().min(1),
        status: z.string().min(1),
        environment: z.string().optional(),
      })
      .safeParse(order?.vendor).data;
    const confirmed =
      vendor &&
      ((order.provider === 'manual' &&
        order.status === 'manual_sent' &&
        vendor.status === 'sent') ||
        (order.provider === 'lulu' &&
          order.status === 'submitted' &&
          vendor.environment === 'production' &&
          !['CANCELED', 'CANCELLED', 'REJECTED', 'ERROR', 'PAYMENT_FAILED'].includes(
            vendor.status.toUpperCase(),
          )));
    if (!confirmed)
      return Response.json({ error: 'Dispatch not confirmed' }, { status: 409, headers });

    // Keep the open-state and linkage checks in the write so a concurrent close wins.
    const changed = await getBackofficeDb()
      .update(tickets)
      .set({ status: 'in_progress', updatedAt: new Date() })
      .where(
        and(
          eq(tickets.id, ticketId),
          eq(tickets.category, 'print_request'),
          eq(tickets.status, 'open'),
          sql`lower(${tickets.metadata}->>'printRequestId') = ${printRequestId}`,
        ),
      )
      .returning({ id: tickets.id });
    return Response.json({ updated: changed.length === 1 }, { headers });
  } catch {
    console.error('Could not update dispatched print ticket', { ticketId, printRequestId });
    return Response.json({ error: 'Ticket status unavailable' }, { status: 503, headers });
  }
}
