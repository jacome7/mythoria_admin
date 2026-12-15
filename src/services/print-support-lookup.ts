import { z } from 'zod';
import { callPrintDomain } from '@/services/print';

export const printSupportOrderReference = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.union([z.uuid(), z.string().regex(/^(?:[a-f0-9]{8}|#[a-f0-9]{4})$/)]));

export const printSupportSenderEmail = z.string().trim().max(255).email().toLowerCase();

const customerPrintSupportOrder = z.object({
  printRequestId: z.uuid(),
  ticketId: z.uuid(),
  orderNumber: z.string().regex(/^[A-F0-9]{8}$/),
  orderUrl: z.url({ protocol: /^https$/ }),
  product: z.enum(['a5', 'square']),
  binding: z.enum(['paperback', 'hardcover']),
  copies: z.number().int().positive(),
  deliveryPriority: z.enum(['normal', 'faster']).default('normal'),
  fasterDeliveryCredits: z.number().int().nonnegative().default(0),
  fasterDeliveryCents: z.number().int().nonnegative().optional(),
  status: z.enum([
    'received',
    'preparing',
    'proof_ready',
    'on_hold',
    'sent_to_printer',
    'in_printing',
    'packing',
    'shipped',
    'delivered',
    'cancelled',
  ]),
  requestedAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  proof: z.object({
    version: z.number().int().positive(),
    state: z.enum(['available', 'unavailable', 'not_sent']),
    sentAt: z.iso.datetime().nullable(),
  }),
  tracking: z.array(
    z.object({
      carrier: z.string().nullable(),
      number: z.string().nullable(),
      url: z.string().nullable(),
    }),
  ),
});

export type CustomerPrintSupportOrder = z.infer<typeof customerPrintSupportOrder>;

export function printSupportActorEmail(actor: string) {
  return actor === 'legacy-admin'
    ? 'legacy-admin@mcp.mythoria.invalid'
    : 'print-support@mcp.mythoria.invalid';
}

export async function lookupCustomerPrintOrder(
  input: { purchaserEmail: string; orderReference: string },
  actor: string,
): Promise<CustomerPrintSupportOrder | null> {
  const data = await callPrintDomain<unknown>(
    'getSupportPrintOrder',
    input,
    printSupportActorEmail(actor),
  );
  return customerPrintSupportOrder.nullable().parse(data);
}
