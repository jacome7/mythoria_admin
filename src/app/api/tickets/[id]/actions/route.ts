import { NextResponse } from 'next/server';
import { authenticateAdmin } from '@/lib/api-helpers';
import { hasTrustedAdminOrigin } from '@/lib/admin-request-origin';
import { TicketService } from '@/lib/ticketing/service';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  const actor = await authenticateAdmin();
  if ('error' in actor) return actor.error;
  const { id: ticketId } = await params;
  const body = await request.json().catch(() => null);
  const action = body?.action;
  if (action === 'confirmPayment') {
    return NextResponse.json(
      {
        error:
          'Legacy MB Way confirmation has ended. Reconcile this ticket against the actual transfer.',
        directPaymentsPath: '/revenue/payments',
      },
      { status: 410 },
    );
  }
  if (action !== 'paymentNotReceived') {
    return NextResponse.json({ error: 'Invalid action' }, { status: 400 });
  }
  if (!hasTrustedAdminOrigin(request))
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const result = await TicketService.closeLegacyMbwayWithoutReceipt(ticketId, actor.email);
  if (result) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json(await TicketService.getTicketById(ticketId));
}
