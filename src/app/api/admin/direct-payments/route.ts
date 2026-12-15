import { adminService } from '@/db/services';
import { notificationClient } from '@/lib/notifications/client';
import { getWorkflowsDb } from '@/db';
import { sql, inArray } from 'drizzle-orm';
import { tokenUsageTracking as usage } from '@/db/schema/workflows/token-usage';
import { z } from 'zod';
import { authenticateAdmin } from '@/lib/api-helpers';
import { hasTrustedAdminOrigin } from '@/lib/admin-request-origin';
import { logAdminAudit } from '@/lib/audit';
import { getPrintIdTokenClient } from '@/services/print';

const grantKey = { authorId: z.uuid(), requestKey: z.uuid() };
const grantAmount = z.number().int().positive().max(100000);
const mutation = { requestKey: z.uuid(), reason: z.string().trim().min(5).max(400) };
const scope = z.discriminatedUnion('operation', [
  z.strictObject({ operation: z.literal('overview'), authorId: z.uuid().optional() }),
  z.strictObject({
    operation: z.literal('grantStatus'),
    ...grantKey,
    notifyAmountCents: grantAmount.optional(),
  }),
  z.strictObject({
    operation: z.literal('grant'),
    ...grantKey,
    ...mutation,
    amountCents: grantAmount,
  }),
  z.strictObject({
    operation: z.literal('refund'),
    ...mutation,
    orderId: z.uuid(),
    amountCents: z.number().int().positive(),
  }),
  z.strictObject({ operation: z.literal('failedEdit'), ...mutation, jobId: z.uuid() }),
]);

const grantEntry = z.object({
  entryId: z.uuid(),
  amountCents: grantAmount,
});
const grantReceipt = grantEntry.extend({ ok: z.literal(true) });
const appliedGrant = grantEntry.extend({ applied: z.literal(true) });

async function notifyGrant(authorId: string, { amountCents, entryId }: z.infer<typeof grantEntry>) {
  try {
    const customer = await adminService.getUserById(authorId);
    if (!customer?.email || customer.accountClosedAt) return 'unknown';
    const result = await notificationClient.sendBalanceGrantNotification({
      authorId,
      amountCents,
      entityId: entryId,
      email: customer.email,
      name: customer.displayName,
      preferredLocale: customer.preferredLocale,
    });
    return result.success && result.deliveryStatus === 'sent' ? 'sent' : 'unknown';
  } catch {
    return 'unknown';
  }
}

const privateHeaders = { 'Cache-Control': 'private, no-store' };

export async function POST(request: Request) {
  const actor = await authenticateAdmin();
  if ('error' in actor) return actor.error;
  if (!hasTrustedAdminOrigin(request))
    return Response.json({ error: 'Forbidden' }, { status: 403 });
  const parsed = scope.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return Response.json(
      { error: 'Check the identifiers, amount and reason.', rejected: true },
      { status: 400 },
    );
  const cmd = parsed.data;
  const recoveringNotification =
    cmd.operation === 'grantStatus' && cmd.notifyAmountCents !== undefined;
  if ((cmd.operation === 'grant' || recoveringNotification) && !request.headers.has('origin')) {
    return Response.json({ error: 'Trusted origin required.', rejected: true }, { status: 403 });
  }
  const audience = process.env.PRINT_INTERNAL_AUDIENCE;
  const base = process.env.WEBAPP_URL;
  if (!base || !audience)
    return Response.json(
      { error: 'WebApp service not configured.', rejected: true },
      { status: 503 },
    );
  const isMutation = cmd.operation !== 'overview' && cmd.operation !== 'grantStatus';
  const audit = {
    actorEmail: actor.email,
    action: 'payment.' + cmd.operation,
    entityType: 'direct_payment',
    entityId:
      'authorId' in cmd
        ? cmd.authorId
        : 'orderId' in cmd
          ? cmd.orderId
          : 'jobId' in cmd
            ? cmd.jobId
            : undefined,
    metadata: isMutation
      ? {
          requestKey: cmd.requestKey,
          reason: cmd.reason,
          amountCents: 'amountCents' in cmd ? cmd.amountCents : undefined,
        }
      : undefined,
  };
  if (cmd.operation === 'grant' && process.env.DIRECT_PAYMENTS_ENABLED !== 'true')
    return Response.json(
      { error: 'Balance grants are disabled.', rejected: true },
      { status: 409 },
    );
  if (isMutation) {
    try {
      await logAdminAudit(
        { ...audit, action: audit.action + '.requested' },
        cmd.operation === 'grant',
      );
    } catch {
      return Response.json(
        { error: 'Audit unavailable. No grant submitted.', rejected: true },
        { status: 503 },
      );
    }
  }
  try {
    const client = await getPrintIdTokenClient(audience);
    const response = await client.request({
      url: new URL('/api/internal/direct-payments/command', base).href,
      method: 'POST',
      data:
        cmd.operation === 'grantStatus'
          ? { operation: cmd.operation, authorId: cmd.authorId, requestKey: cmd.requestKey }
          : cmd,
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
    if (cmd.operation === 'grant') {
      const receipt = grantReceipt.parse(response.data);
      if (receipt.amountCents !== cmd.amountCents) throw new Error('Unexpected grant amount');
      await logAdminAudit({ ...audit, metadata: { ...audit.metadata, entryId: receipt.entryId } });
      const notification = await notifyGrant(cmd.authorId, receipt);
      await logAdminAudit({
        ...audit,
        action: 'payment.grant.notification',
        metadata: { ...audit.metadata, entryId: receipt.entryId, notification },
      });
      return Response.json({ ...receipt, notification }, { headers: privateHeaders });
    }
    if (recoveringNotification) {
      const receipt = appliedGrant.safeParse(response.data);
      if (receipt.success && receipt.data.amountCents === cmd.notifyAmountCents) {
        const notification = await notifyGrant(cmd.authorId, receipt.data);
        await logAdminAudit({
          ...audit,
          action: 'payment.grant.notification',
          metadata: { ...receipt.data, requestKey: cmd.requestKey, notification },
        });
        return Response.json({ ...receipt.data, notification }, { headers: privateHeaders });
      }
    }
    if (isMutation) await logAdminAudit(audit);
    return Response.json(response.data, { headers: privateHeaders });
  } catch (e) {
    const res = (e as { response?: { status?: number; data?: { error?: string } } }).response;
    const rejected = res?.status != null && [400, 401, 403, 404, 409, 422].includes(res.status);
    if (isMutation)
      await logAdminAudit({
        ...audit,
        action: audit.action + (rejected ? '.rejected' : '.unconfirmed'),
        metadata: { ...audit.metadata, code: res?.data?.error },
      });
    return Response.json(
      {
        rejected,
        error:
          typeof res?.data?.error === 'string'
            ? res.data.error
            : 'No confirmation. Reconcile before retrying.',
      },
      { status: res?.status ?? 502 },
    );
  }
}
