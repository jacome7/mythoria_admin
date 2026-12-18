import { hasTrustedAdminOrigin } from '@/lib/admin-request-origin';
import { z } from 'zod';
import { authenticateAdmin } from '@/lib/api-helpers';
import { logAdminAudit } from '@/lib/audit';
import { TicketService } from '@/lib/ticketing/service';
import type { TicketMetadata } from '@/lib/ticketing/types';
import { callPrintDomain, PrintDomainError } from '@/services/print';

type PrintSettings = {
  proofReviewHours?: number;
  automaticLuluRelease?: boolean;
  automaticPartnerRelease?: boolean;
  eligiblePartnerCount?: number | null;
  defaultProvider: string;
  maxEurPerCopy: number;
  hardcoverEnabled?: boolean;
  groundEnabled?: boolean;
};
function auditSettings(settings: PrintSettings) {
  return {
    proofReviewHours: settings.proofReviewHours ?? 24,
    automaticLuluRelease: settings.automaticLuluRelease ?? false,
    automaticPartnerRelease: settings.automaticPartnerRelease ?? false,
    eligiblePartnerCount: settings.eligiblePartnerCount ?? null,
    defaultProvider: settings.defaultProvider,
    maxEurPerCopy: settings.maxEurPerCopy,
    hardcoverEnabled: settings.hardcoverEnabled,
    groundEnabled: settings.groundEnabled,
  };
}

const printerMessageSchema = {
  ticketId: z.uuid(),
  proofVersion: z.number().int().positive(),
  subject: z.string().trim().min(1).max(200),
  bodyText: z.string(),
  deliveryMethod: z.enum(['pickup', 'ship']).optional(),
};

const requestSchema = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('getConfig') }),
  z.object({
    operation: z.literal('resolveProofIssue'),
    ticketId: z.uuid(),
    issueId: z.string().regex(/^[a-f0-9]{64}$/),
  }),
  z.strictObject({
    operation: z.literal('setConfig'),
    proofReviewHours: z.number().int().min(1).max(168).optional(),
    automaticLuluRelease: z.boolean().optional(),
    automaticPartnerRelease: z.boolean().optional(),
    inboxVerified: z.literal(true).optional(),
    defaultProvider: z.enum(['none', 'lulu']),
    maxEurPerCopy: z.number().min(0).max(99999999.99).finite(),
    hardcoverEnabled: z.boolean().optional(),
    groundEnabled: z.boolean().optional(),
  }),
  ...(['get', 'clear', 'reconcile'] as const).map((operation) =>
    z.object({ operation: z.literal(operation), ticketId: z.string().uuid() }),
  ),
  z.object({
    operation: z.literal('revise'),
    ticketId: z.uuid(),
    proofVersion: z.number().int().positive(),
  }),
  ...(['acceptLayout', 'fixLayout', 'recheckLayout'] as const).map((operation) =>
    z.object({
      operation: z.literal(operation),
      ticketId: z.uuid(),
      proofVersion: z.number().int().positive(),
      proofIdentity: z.string().regex(/^[a-f0-9]{64}$/),
    }),
  ),
  z.object({
    operation: z.literal('forceAcceptLayout'),
    ticketId: z.uuid(),
    proofVersion: z.number().int().positive(),
    proofIdentity: z.string().regex(/^[a-f0-9]{64}$/),
    justification: z.string().trim().min(1).max(1000),
    visualReviewConfirmed: z.literal(true),
  }),
  z.object({
    operation: z.literal('assignPrinter'),
    ticketId: z.uuid(),
    proofVersion: z.number().int().positive(),
    partnerId: z.uuid(),
  }),
  z.object({ operation: z.literal('previewPrinter'), ...printerMessageSchema }),
  z.object({
    operation: z.literal('sendPrinter'),
    ...printerMessageSchema,
    previewId: z.string().regex(/^[a-f0-9]{64}$/),
    checkedInbox: z.literal(true),
    urgentReason: z.string().trim().min(10).max(500).optional(),
  }),
  z.object({
    operation: z.literal('verifyPrinter'),
    ticketId: z.uuid(),
    reservationId: z.uuid(),
  }),
  z.object({
    operation: z.literal('retryPrinter'),
    ticketId: z.uuid(),
    reservationId: z.uuid(),
    reason: z.string().trim().min(1).max(500),
    verifiedNotSent: z.literal(true),
  }),
  z.object({
    operation: z.literal('prepare'),
    ticketId: z.string().uuid(),
    runImmediately: z.boolean().optional(),
  }),
  ...(['cancel', 'cancelBeforeDispatch'] as const).map((operation) =>
    z.object({
      operation: z.literal(operation),
      ticketId: z.string().uuid(),
      reason: z.string().trim().min(1).max(500),
    }),
  ),
  z.object({
    operation: z.literal('select'),
    ticketId: z.string().uuid(),
    provider: z.enum(['manual', 'lulu']),
  }),
  z.object({
    operation: z.literal('hold'),
    ticketId: z.string().uuid(),
    reason: z.string().trim().min(1).max(500),
  }),
  z.object({
    operation: z.literal('submit'),
    ticketId: z.string().uuid(),
    confirmationId: z.uuid(),
    checkedInbox: z.literal(true),
    confirmedTotalEur: z.number().positive().finite(),
    proofVersion: z.number().int().positive().optional(),
  }),
  z.object({
    operation: z.literal('selectShipping'),
    ticketId: z.uuid(),
    confirmationId: z.uuid(),
    shippingLevel: z.string().trim().min(1).max(80),
    proofVersion: z.number().int().positive(),
  }),
  z.object({
    operation: z.literal('refreshShipping'),
    ticketId: z.uuid(),
    confirmationId: z.uuid(),
    proofVersion: z.number().int().positive(),
  }),
  z.object({
    operation: z.literal('correctSquareEdition'),
    ticketId: z.uuid(),
    expectedRevision: z.uuid(),
    correctedRevision: z.uuid(),
    reason: z.string().trim().min(1).max(500),
  }),
  z.object({
    operation: z.literal('correctShipping'),
    ticketId: z.string().uuid(),
    customerConfirmed: z.literal(true),
    expectedProofVersion: z.number().int().positive().optional(),
    shippingAddress: z.object({
      name: z.string().trim().min(1).max(120),
      street1: z.string().trim().min(1).max(255),
      street2: z.string().trim().max(255).optional(),
      city: z.string().trim().min(1).max(120),
      postcode: z.string().trim().max(20),
      country_code: z
        .string()
        .trim()
        .toUpperCase()
        .regex(/^[A-Z]{2}$/),
      state_code: z.string().trim().max(120).optional(),
      phone_number: z.string().trim().max(30),
      email: z.string().trim().email().max(255),
      recipient_tax_id: z.string().trim().max(40).optional(),
    }),
  }),
]);

function commandAuditMetadata(command: z.infer<typeof requestSchema>) {
  switch (command.operation) {
    case 'correctSquareEdition':
      return {
        previousRevision: command.expectedRevision,
        correctedRevision: command.correctedRevision,
        reason: command.reason,
      };
    case 'cancel':
    case 'cancelBeforeDispatch':
      return { reason: command.reason };
    case 'retryPrinter':
      return { reservationId: command.reservationId, reason: command.reason };
    case 'verifyPrinter':
      return { reservationId: command.reservationId };
    case 'acceptLayout':
    case 'fixLayout':
    case 'recheckLayout':
      return { proofVersion: command.proofVersion, proofIdentity: command.proofIdentity };
    case 'forceAcceptLayout':
      return {
        proofVersion: command.proofVersion,
        proofIdentity: command.proofIdentity,
        justification: command.justification,
        visualReviewConfirmed: command.visualReviewConfirmed,
      };
    case 'assignPrinter':
      return { proofVersion: command.proofVersion, partnerId: command.partnerId };
    case 'sendPrinter':
      return {
        proofVersion: command.proofVersion,
        ...(command.deliveryMethod && { deliveryMethod: command.deliveryMethod }),
        ...(command.urgentReason && { urgentReason: command.urgentReason }),
      };
    case 'revise':
      return { proofVersion: command.proofVersion };
    case 'selectShipping':
      return { shippingLevel: command.shippingLevel, proofVersion: command.proofVersion };
    default:
      return undefined;
  }
}

export async function POST(request: Request) {
  const actor = await authenticateAdmin();
  if ('error' in actor) return actor.error;
  if (!hasTrustedAdminOrigin(request))
    return Response.json({ error: 'Forbidden' }, { status: 403 });
  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: 'Invalid print command' }, { status: 400 });
  const command = parsed.data;
  if (command.operation === 'previewPrinter' || command.operation === 'sendPrinter') {
    const trimmed = command.bodyText.trim();
    if (!command.deliveryMethod) command.bodyText = trimmed;
    if (command.bodyText.length > 5000 || (command.deliveryMethod && !trimmed)) {
      return Response.json({ error: 'Invalid print command' }, { status: 400 });
    }
  }
  try {
    let input: Record<string, unknown> = {};
    let previousSettings: PrintSettings | undefined;
    if (command.operation === 'setConfig') {
      previousSettings = await callPrintDomain<PrintSettings>('getConfig', {}, actor.email);
      input = {
        defaultProvider: command.defaultProvider,
        maxEurPerCopy: command.maxEurPerCopy,
        ...(command.proofReviewHours !== undefined && {
          proofReviewHours: command.proofReviewHours,
        }),
        ...(command.automaticLuluRelease !== undefined && {
          automaticLuluRelease: command.automaticLuluRelease,
        }),
        ...(command.automaticPartnerRelease !== undefined && {
          automaticPartnerRelease: command.automaticPartnerRelease,
        }),
        ...(command.inboxVerified && { inboxVerified: command.inboxVerified }),
        ...(command.hardcoverEnabled !== undefined && {
          hardcoverEnabled: command.hardcoverEnabled,
        }),
        ...(command.groundEnabled !== undefined && { groundEnabled: command.groundEnabled }),
      };
    } else if ('ticketId' in command) {
      const ticket = await TicketService.getTicketById(command.ticketId);
      const metadata = ticket?.metadata as TicketMetadata | null;
      if (!ticket || ticket.category !== 'print_request' || !metadata?.printRequestId) {
        return Response.json({ error: 'Linked print request not found' }, { status: 404 });
      }
      if (
        ![
          'get',
          'reconcile',
          'verifyPrinter',
          'resolveProofIssue',
          'cancelBeforeDispatch',
        ].includes(command.operation) &&
        ['closed', 'resolved'].includes(ticket.status)
      ) {
        return Response.json({ error: 'Ticket is closed or resolved' }, { status: 409 });
      }
      input = { ...command, printRequestId: metadata.printRequestId };
      delete input.operation;
    }
    if (!['get', 'getConfig', 'previewPrinter'].includes(command.operation)) {
      const event = {
        actorEmail: actor.email,
        action: `print.${command.operation}`,
        entityType: 'print',
        entityId: 'ticketId' in command ? command.ticketId : undefined,
        metadata: commandAuditMetadata(command),
      };
      if (command.operation === 'forceAcceptLayout') {
        await logAdminAudit(event, true);
      } else {
        await logAdminAudit(event);
      }
    }
    const data = await callPrintDomain(command.operation, input, actor.email);
    if (command.operation === 'setConfig') {
      await logAdminAudit({
        actorEmail: actor.email,
        action: 'print.settings_updated',
        entityType: 'print_settings',
        metadata: {
          outcome: 'success',
          previous: previousSettings && auditSettings(previousSettings),
          current: auditSettings(data as PrintSettings),
        },
      });
    }
    return Response.json({ data }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error) {
    if (command.operation === 'setConfig') {
      await logAdminAudit({
        actorEmail: actor.email,
        action: 'print.settings_updated',
        entityType: 'print_settings',
        metadata: { outcome: 'failed' },
      });
    }
    if (error instanceof PrintDomainError)
      return Response.json({ error: error.message }, { status: error.status });
    console.error('Print command failed', { operation: command.operation, error });
    return Response.json({ error: 'Print command failed' }, { status: 500 });
  }
}
