import { getWorkflowsDb } from '@/db';
import { sql, inArray } from 'drizzle-orm';
import { tokenUsageTracking as usage } from '@/db/schema/workflows/token-usage';
import { z } from 'zod';
import { authenticateAdmin } from '@/lib/api-helpers';
import { hasTrustedAdminOrigin } from '@/lib/admin-request-origin';
import { logAdminAudit } from '@/lib/audit';
import { getPrintIdTokenClient } from '@/services/print';

const scope = z
  .object({
    operation: z.enum(['overview', 'grant', 'refund', 'failedEdit']),
    authorId: z.uuid().optional(),
    orderId: z.uuid().optional(),
    jobId: z.uuid().optional(),
    amountCents: z.number().int().positive().optional(),
    reason: z.string().trim().min(5).max(400).optional(),
    requestKey: z.uuid().optional(),
  })
  .strict();

export async function POST(request: Request) {
  const actor = await authenticateAdmin();
  if ('error' in actor) return actor.error;
  if (!hasTrustedAdminOrigin(request))
    return Response.json({ error: 'Forbidden' }, { status: 403 });
  const parsed = scope.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return Response.json({ error: 'Check the identifiers, amount and reason.' }, { status: 400 });
  const cmd = parsed.data;
  const audience = process.env.PRINT_INTERNAL_AUDIENCE;
  const base = process.env.WEBAPP_URL;
  if (!base || !audience)
    return Response.json({ error: 'WebApp service not configured.' }, { status: 503 });
  const audit = {
    actorEmail: actor.email,
    action: 'payment.' + cmd.operation,
    entityType: 'direct_payment',
    entityId: cmd.orderId ?? cmd.authorId ?? cmd.jobId,
    metadata: { requestKey: cmd.requestKey, reason: cmd.reason, amountCents: cmd.amountCents },
  };
  if (cmd.operation !== 'overview')
    await logAdminAudit({ ...audit, action: audit.action + '.requested' });
  try {
    const client = await getPrintIdTokenClient(audience);
    const response = await client.request({
      url: new URL('/api/internal/direct-payments/command', base).href,
      method: 'POST',
      data: cmd,
      retry: false,
      timeout: 30000,
    });
    if (cmd.operation === 'overview') {
      const data = response.data as {
        orders: Array<{ runId?: string; storyId?: string; aiEur?: number }>;
      };
      const runs = data.orders.flatMap((o) => (o.runId ? [o.runId] : []));
      if (runs.length) {
        // Never attribute another generation, retry, or purchaser's spend by story alone.
        const id = sql<string>`${usage.inputPromptJson}->>'billingRunId'`;
        try {
          const rows = await getWorkflowsDb()
            .select({
              id,
              storyId: usage.storyId,
              eur: sql<string>`sum(${usage.estimatedCostInEuros})`,
            })
            .from(usage)
            .where(inArray(id, runs))
            .groupBy(id, usage.storyId);
          const costs = new Map(rows.map((r) => [r.id + ':' + r.storyId, Number(r.eur)]));
          for (const order of data.orders)
            order.aiEur = costs.get(order.runId + ':' + order.storyId);
        } catch {
          console.warn('Direct payment usage data unavailable');
        }
      }
    }
    if (cmd.operation !== 'overview') await logAdminAudit(audit);
    return Response.json(response.data, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (e) {
    const res = (e as { response?: { status?: number; data?: { error?: string } } }).response;
    if (cmd.operation !== 'overview')
      await logAdminAudit({ ...audit, action: audit.action + '.unconfirmed' });
    return Response.json(
      {
        error:
          typeof res?.data?.error === 'string'
            ? res.data.error
            : 'No confirmation. Reconcile before retrying.',
      },
      { status: res?.status ?? 502 },
    );
  }
}
