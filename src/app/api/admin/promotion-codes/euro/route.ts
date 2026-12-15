import { z } from 'zod';
import { authenticateAdmin } from '@/lib/api-helpers';
import { hasTrustedAdminOrigin } from '@/lib/admin-request-origin';
import { logAdminAudit } from '@/lib/audit';
import { saveEuroPromotion } from '@/db/services/euro-promotions';

const date = z.iso.datetime({ offset: true });
const reason = z.string().trim().min(5).max(400);
const terms = {
  amountCents: z.number().int().min(1).max(100000),
  maxGlobalRedemptions: z.number().int().min(1).max(1000000).nullable(),
  maxRedemptionsPerUser: z.number().int().min(1).max(1000000),
  validFrom: date.nullable(),
  validUntil: date.nullable(),
};

const command = z.discriminatedUnion('operation', [
  z.strictObject({
    operation: z.literal('create'),
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9][A-Z0-9_-]{1,63}$/),
    ...terms,
    reason,
  }),
  z.strictObject({ operation: z.literal('edit'), id: z.uuid(), updatedAt: date, ...terms, reason }),
  z.strictObject({
    operation: z.literal('setActive'),
    id: z.uuid(),
    updatedAt: date,
    active: z.boolean(),
    reason,
  }),
]);

export async function POST(request: Request) {
  const actor = await authenticateAdmin();
  if ('error' in actor) return actor.error;
  if (!request.headers.has('origin') || !hasTrustedAdminOrigin(request))
    return Response.json({ error: 'Forbidden' }, { status: 403 });
  if (process.env.DIRECT_PAYMENTS_ENABLED !== 'true') {
    return Response.json({ error: 'Euro promotions are disabled.' }, { status: 409 });
  }
  const parsed = command.safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    return Response.json({ error: 'Check the promotion fields and reason.' }, { status: 400 });

  const input = parsed.data;
  if (
    input.operation !== 'setActive' &&
    input.validFrom &&
    input.validUntil &&
    new Date(input.validFrom) >= new Date(input.validUntil)
  ) {
    return Response.json({ error: 'The end date must follow the start date.' }, { status: 400 });
  }
  const audit = {
    actorEmail: actor.email,
    action: 'promotion.euro.' + input.operation,
    entityType: 'promotion_code',
    entityId: 'id' in input ? input.id : input.code,
    metadata: input,
  };
  try {
    await logAdminAudit({ ...audit, action: audit.action + '.requested' }, true);
  } catch {
    return Response.json({ error: 'Audit unavailable. No change was submitted.' }, { status: 503 });
  }
  try {
    const result = await saveEuroPromotion(input);
    if ('error' in result && result.error) {
      await logAdminAudit({
        ...audit,
        action: audit.action + '.rejected',
        metadata: { ...input, status: result.status },
      });
      return Response.json({ error: result.error }, { status: result.status });
    }
    if (!result.promotionCode) throw new Error('Missing promotion result');
    await logAdminAudit({ ...audit, entityId: result.promotionCode.promotionCodeId });
    return Response.json(result, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch {
    await logAdminAudit({ ...audit, action: audit.action + '.unconfirmed' });
    return Response.json(
      { error: 'Change unconfirmed. Reload the promotion record before retrying.' },
      { status: 503 },
    );
  }
}
