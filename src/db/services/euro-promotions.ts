import { eq } from 'drizzle-orm';
import { getMythoriaDb } from '@/db';
import { promotionCodes } from '@/db/schema/promotion-codes';

type Terms = {
  amountCents: number;
  maxGlobalRedemptions: number | null;
  maxRedemptionsPerUser: number;
  validFrom: string | null;
  validUntil: string | null;
};

export type EuroPromotionCommand =
  | ({ operation: 'create'; code: string } & Terms)
  | ({ operation: 'edit'; id: string; updatedAt: string } & Terms)
  | { operation: 'setActive'; id: string; updatedAt: string; active: boolean };

function settings(command: Terms) {
  return {
    amountCents: command.amountCents,
    maxGlobalRedemptions: command.maxGlobalRedemptions,
    maxRedemptionsPerUser: command.maxRedemptionsPerUser,
    validFrom: command.validFrom ? new Date(command.validFrom) : null,
    validUntil: command.validUntil ? new Date(command.validUntil) : null,
  };
}

export async function saveEuroPromotion(command: EuroPromotionCommand) {
  return getMythoriaDb().transaction(async (tx) => {
    if (command.operation === 'create') {
      const [created] = await tx
        .insert(promotionCodes)
        .values({
          code: command.code,
          active: false,
          ...settings(command),
        })
        .onConflictDoNothing({ target: promotionCodes.code })
        .returning();
      return created
        ? { promotionCode: created }
        : { error: 'This code already exists.', status: 409 };
    }
    const match = eq(promotionCodes.promotionCodeId, command.id);
    const [existing] = await tx.select().from(promotionCodes).where(match).for('update');
    if (!existing) return { error: 'Promotion code not found.', status: 404 };
    if (existing.updatedAt.toISOString() !== command.updatedAt) {
      return { error: 'This code changed. Reload it and review its settings.', status: 409 };
    }
    if (command.operation === 'edit' && existing.amountCents === null) {
      return { error: 'Only status can be changed for a historic code.', status: 409 };
    }
    const [updated] = await tx
      .update(promotionCodes)
      .set({
        ...(command.operation === 'edit' ? settings(command) : { active: command.active }),
        updatedAt: new Date(),
      })
      .where(match)
      .returning();
    return { promotionCode: updated };
  });
}
