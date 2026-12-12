import { createHash } from 'node:crypto';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { getBackofficeDb } from '@/db';
import { adminAuditEvents } from '@/db/schema/admin-audit';
import { ticketComments, tickets } from '@/db/schema/tickets';
import { callPrintDomain, PrintDomainError } from '@/services/print';
import {
  lookupCustomerPrintOrder,
  printSupportActorEmail,
  printSupportOrderReference,
  printSupportSenderEmail,
} from '@/services/print-support-lookup';

const requestTypes = [
  'proof_approval',
  'proof_objection',
  'status',
  'tracking',
  'address_change',
  'cancellation',
  'refund',
  'replacement',
  'other',
] as const;

export const printSupportRequestSchema = z.strictObject({
  orderReference: printSupportOrderReference.optional(),
  sourceMessageId: z.string().regex(/^[A-Za-z0-9_-]{1,128}$/),
  senderEmail: printSupportSenderEmail,
  receivedAt: z.iso.datetime({ offset: true }).transform((value) => new Date(value).toISOString()),
  requestType: z.enum(requestTypes),
  additionalRequestTypes: z
    .array(z.enum(requestTypes))
    .max(requestTypes.length - 1)
    .optional(),
  proofVersion: z.number().int().positive().max(2147483647).optional(),
});

type PrintSupportRequest = z.input<typeof printSupportRequestSchema>;
type RequestType = (typeof requestTypes)[number];

const labels: Record<RequestType, string> = {
  proof_approval: 'Reported proof approval',
  proof_objection: 'Reported proof objection',
  status: 'Order status request',
  tracking: 'Tracking request',
  address_change: 'Delivery address change request',
  cancellation: 'Cancellation request',
  refund: 'Refund request',
  replacement: 'Replacement request',
  other: 'Other print request',
};

const dispositionSchema = z.enum(['approval', 'objection', 'cancellation', 'address_correction']);
const protectiveDispositions = [
  ['cancellation', 'cancellation'],
  ['address_change', 'address_correction'],
  ['proof_objection', 'objection'],
  ['proof_approval', 'approval'],
] as const;

const replyResolution = z.object({
  outcome: z.enum(['evidence_only', 'hold_applied', 'already_held', 'triage']),
  reason: z
    .enum([
      'purchaser_mismatch',
      'order_not_customer',
      'proof_changed',
      'proof_not_sent',
      'reply_before_proof',
      'reply_before_order',
      'fulfillment_locked',
      'order_changed',
      'message_conflict',
    ])
    .optional(),
});

const intakeSchema = z.object({
  fingerprint: z.string(),
  ticketId: z.uuid(),
  outcome: z.enum(['recorded', 'staff_review', 'handed_off']),
  command: z
    .object({
      printRequestId: z.uuid(),
      ticketId: z.uuid(),
      proofVersion: z.number().int().positive(),
      disposition: dispositionSchema,
    })
    .optional(),
});

const resultSchema = z.object({
  ticketId: z.uuid(),
  outcome: z.enum(['recorded', 'staff_review', 'handed_off', 'hold_applied', 'already_held']),
  reason: replyResolution.shape.reason,
});

const auditEntity = 'print_support_message';
const receivedAction = 'print.support_request_received';
const processedAction = 'print.support_request_processed';
type Transaction = Parameters<Parameters<ReturnType<typeof getBackofficeDb>['transaction']>[0]>[0];

const triageLabels: Record<NonNullable<z.infer<typeof replyResolution>['reason']>, string> = {
  purchaser_mismatch: 'The current purchaser could not be matched.',
  order_not_customer: 'A paid customer order could not be verified.',
  proof_changed: 'The proof version changed.',
  proof_not_sent: 'There is no matching sent proof.',
  reply_before_proof: 'The inbox message predates the current proof.',
  reply_before_order: 'The inbox message predates the order.',
  fulfillment_locked: 'The current fulfillment stage requires staff action.',
  order_changed: 'The order changed while handling the request.',
  message_conflict: 'This inbox message has conflicting fulfillment evidence.',
};

function digest(value: string) {
  return createHash('sha256').update(value).digest('hex');
}

async function readIntake(db: Pick<Transaction, 'select'>, sourceKey: string) {
  const rows = await db
    .select({ action: adminAuditEvents.action, metadata: adminAuditEvents.metadata })
    .from(adminAuditEvents)
    .where(
      and(
        eq(adminAuditEvents.entityType, auditEntity),
        eq(adminAuditEvents.entityId, sourceKey),
        inArray(adminAuditEvents.action, [receivedAction, processedAction]),
      ),
    );
  const received = rows.find((row) => row.action === receivedAction);
  const processed = rows.find((row) => row.action === processedAction);
  return {
    intake: received ? intakeSchema.parse(received.metadata) : null,
    result: processed ? resultSchema.parse(processed.metadata) : null,
  };
}

async function lockIntake(tx: Transaction, sourceKey: string) {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${sourceKey}, 0))`);
  return readIntake(tx, sourceKey);
}

async function createHandoff(
  tx: Transaction,
  typeLabel: string,
  description: string,
  urgent: boolean,
) {
  const [handoff] = await tx
    .insert(tickets)
    .values({
      category: 'other',
      subject: `Print support — ${typeLabel}`,
      description,
      priority: urgent ? 'high' : 'medium',
    })
    .returning({ id: tickets.id });
  return handoff.id;
}

async function addInternalNote(tx: Transaction, ticketId: string, body: string, urgent = false) {
  await tx.insert(ticketComments).values({ ticketId, isInternal: true, body });
  await tx
    .update(tickets)
    .set({ updatedAt: new Date(), ...(urgent && { priority: 'high' }) })
    .where(eq(tickets.id, ticketId));
}

export async function recordPrintSupportRequest(raw: PrintSupportRequest, actor: string) {
  const { requestType, additionalRequestTypes, ...request } = printSupportRequestSchema.parse(raw);
  const types = requestTypes.filter(
    (type) => type === requestType || additionalRequestTypes?.includes(type),
  );
  const disposition = protectiveDispositions.find(([type]) => types.includes(type))?.[1];
  const urgent = Boolean(disposition && disposition !== 'approval');
  const staffReview = types.some(
    (type) => type !== 'status' && type !== 'tracking' && type !== 'proof_approval',
  );
  // The provider message ID identifies one inbox message, independent of the proposed order.
  const sourceKey = digest(`gmail:${request.sourceMessageId}`);
  const fingerprint = digest(JSON.stringify({ ...request, types }));
  const actorEmail = printSupportActorEmail(actor);
  const { getBackofficeDb } = await import('@/db');
  const db = getBackofficeDb();
  const typeLabel = types.map((type) => labels[type]).join(', ');
  const context = [
    `${typeLabel} from Ops Center (Gmail message ${request.sourceMessageId}).`,
    `Inbox timestamp ${request.receivedAt}.`,
    ...(request.proofVersion === undefined
      ? []
      : [`Reported proof version ${request.proofVersion}.`]),
    'The original message and any attachments are in the support mailbox.',
  ].join('\n');
  const existing = await readIntake(db, sourceKey);
  const order =
    !existing.intake && request.orderReference
      ? await lookupCustomerPrintOrder(
          { purchaserEmail: request.senderEmail, orderReference: request.orderReference },
          actor,
        )
      : null;
  const reserved = existing.intake
    ? { ...existing, intake: existing.intake }
    : await db.transaction(async (tx) => {
        const previous = await lockIntake(tx, sourceKey);
        if (previous.intake) return { ...previous, intake: previous.intake };

        const [linkedTicket] = order
          ? await tx
              .select({ id: tickets.id, status: tickets.status })
              .from(tickets)
              .where(
                and(
                  eq(tickets.id, order.ticketId),
                  eq(tickets.category, 'print_request'),
                  sql`lower(${tickets.metadata}->>'printRequestId') = ${order.printRequestId}`,
                ),
              )
              .for('update')
          : [];

        const proofVersion =
          disposition === 'address_correction' || disposition === 'cancellation'
            ? order?.proof.version
            : request.proofVersion;
        const command =
          linkedTicket && order && disposition && proofVersion !== undefined
            ? {
                printRequestId: order.printRequestId,
                ticketId: order.ticketId,
                proofVersion,
                disposition,
              }
            : undefined;
        const needsHandoff =
          !linkedTicket || (staffReview && ['closed', 'resolved'].includes(linkedTicket.status));
        const ticketId = needsHandoff
          ? await createHandoff(
              tx,
              typeLabel,
              linkedTicket
                ? `Staff follow-up for print ticket ${linkedTicket.id}.\n\n${context}`
                : `Verify the customer and order reference before proceeding.\n\n${context}`,
              urgent,
            )
          : linkedTicket.id;

        if (linkedTicket) {
          await addInternalNote(
            tx,
            linkedTicket.id,
            ticketId === linkedTicket.id
              ? context
              : `${context}\nStaff follow-up ticket ${ticketId}.`,
            ticketId === linkedTicket.id && urgent,
          );
        }

        const intake = intakeSchema.parse({
          fingerprint,
          ticketId,
          outcome: !linkedTicket ? 'handed_off' : staffReview ? 'staff_review' : 'recorded',
          ...(command && { command }),
        });
        await tx.insert(adminAuditEvents).values({
          actorEmail,
          action: receivedAction,
          entityType: auditEntity,
          entityId: sourceKey,
          metadata: { ...intake, requestTypes: types, provenance: 'ops_center_reported' },
        });
        return { intake, result: null };
      });

  if (reserved.intake.fingerprint !== fingerprint) {
    return { outcome: 'message_conflict' as const };
  }
  if (reserved.result) return { ...reserved.result, duplicate: true };

  return db.transaction(async (tx) => {
    const previous = await lockIntake(tx, sourceKey);
    if (previous.result) return { ...previous.result, duplicate: true };

    // Keep retries for this message serialized. The domain receipt also covers a lost reply
    // or an Admin transaction failure after WebApp committed the hold.
    let reply: z.infer<typeof replyResolution> | null = null;
    if (reserved.intake.command) {
      try {
        reply = replyResolution.parse(
          await callPrintDomain(
            'recordProofReply',
            {
              ...reserved.intake.command,
              messageId: request.sourceMessageId,
              senderEmail: request.senderEmail,
              receivedAt: request.receivedAt,
            },
            actorEmail,
          ),
        );
      } catch (error) {
        if (
          !(error instanceof PrintDomainError) ||
          !['print_order_not_found', 'print_ticket_mismatch'].includes(error.code ?? '')
        ) {
          throw error;
        }
        reply = { outcome: 'triage', reason: 'order_changed' };
      }
    }

    let ticketId = reserved.intake.ticketId;
    // A thank-you for an older or already released proof can't authorize a change.
    const lateAcknowledgment =
      !staffReview &&
      disposition === 'approval' &&
      reply?.outcome === 'triage' &&
      (reply.reason === 'proof_changed' || reply.reason === 'fulfillment_locked');
    if (reply && reply.outcome !== 'evidence_only' && !lateAcknowledgment) {
      const outcomeLabel = {
        hold_applied: 'Fulfillment placed on hold for staff review.',
        already_held: 'Fulfillment is already on hold. Review the customer’s request.',
        triage: 'Fulfillment requires staff review.',
      }[reply.outcome];
      const body = reply.reason ? `${outcomeLabel} ${triageLabels[reply.reason]}` : outcomeLabel;
      const [current] = await tx
        .select({ status: tickets.status })
        .from(tickets)
        .where(eq(tickets.id, ticketId))
        .for('update');
      if (!current || ['closed', 'resolved'].includes(current.status)) {
        const linkedContext = current ? `Staff follow-up for print ticket ${ticketId}.\n\n` : '';
        const nextTicketId = await createHandoff(
          tx,
          typeLabel,
          `${linkedContext}${context}\n${body}`,
          urgent,
        );
        if (current)
          await addInternalNote(tx, ticketId, `${body}\nStaff follow-up ticket ${nextTicketId}.`);
        ticketId = nextTicketId;
      } else {
        await addInternalNote(
          tx,
          ticketId,
          `Gmail message ${request.sourceMessageId}. ${body}`,
          urgent,
        );
      }
    }

    const result = resultSchema.parse({
      ticketId,
      outcome:
        reply?.outcome === 'triage' && !lateAcknowledgment
          ? 'staff_review'
          : reply?.outcome === 'hold_applied' || reply?.outcome === 'already_held'
            ? reply.outcome
            : reserved.intake.outcome,
      reason: reply?.reason,
    });
    await tx.insert(adminAuditEvents).values({
      actorEmail,
      action: processedAction,
      entityType: auditEntity,
      entityId: sourceKey,
      metadata: result,
    });
    return { ...result, duplicate: false };
  });
}
