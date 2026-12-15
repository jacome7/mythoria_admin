import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { authenticateRequest, unauthorizedResponse } from '@/lib/auth/middleware';
import { TicketService } from '@/lib/ticketing/service';
import type { TicketMetadata } from '@/lib/ticketing/types';

const schema = z.object({
  ticketId: z.uuid().toLowerCase(),
  printRequestId: z.uuid().toLowerCase(),
});
const headers = { 'Cache-Control': 'private, no-store' };

export async function POST(request: NextRequest) {
  const actor = await authenticateRequest(request);
  if (!actor.success) return unauthorizedResponse(actor.error);
  if (actor.source !== 'api-key') {
    return Response.json({ error: 'Forbidden' }, { status: 403, headers });
  }
  const input = schema.safeParse(await request.json().catch(() => null));
  if (!input.success) {
    return Response.json({ error: 'Invalid ticket linkage' }, { status: 400, headers });
  }
  const { ticketId, printRequestId } = input.data;
  try {
    const ticket = await TicketService.getTicketById(ticketId);
    const metadata = ticket?.metadata as TicketMetadata | null;
    const eligible = Boolean(
      ticket?.category === 'print_request' &&
      (ticket.status === 'open' || ticket.status === 'in_progress') &&
      metadata?.printRequestId?.toLowerCase() === printRequestId,
    );
    return Response.json({ eligible }, { headers });
  } catch (error) {
    console.error('Could not check print dispatch ticket eligibility', { ticketId, error });
    return Response.json({ error: 'Ticket eligibility unavailable' }, { status: 503, headers });
  }
}
