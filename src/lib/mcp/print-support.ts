import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
  lookupCustomerPrintOrder,
  printSupportOrderReference,
  printSupportSenderEmail,
} from '@/services/print-support-lookup';
import { printSupportRequestSchema, recordPrintSupportRequest } from '@/services/print-support';

function result(data: Record<string, unknown>, isError = false) {
  return {
    ...(isError && { isError }),
    content: [{ type: 'text' as const, text: JSON.stringify(data) }],
  };
}

export function registerPrintSupportTools(server: McpServer, actor: string) {
  server.registerTool(
    'get_print_order_support_context',
    {
      description:
        'Read status, the purchased delivery option and any Faster delivery surcharge in euro cents or historical credits, current proof availability, and recorded tracking for one exact paid customer print order. Use the actual sender address from the support inbox. If no reference is available, ask the sender for the order number from the confirmation email or My Stories.',
      inputSchema: {
        senderEmail: printSupportSenderEmail,
        orderReference: printSupportOrderReference.optional(),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ senderEmail, orderReference }) => {
      if (!orderReference) return result({ status: 'needs_reference' });
      try {
        const order = await lookupCustomerPrintOrder(
          { purchaserEmail: senderEmail, orderReference },
          actor,
        );
        return result(order ? { status: 'found', order } : { status: 'unmatched' });
      } catch {
        console.error('[MCP PRINT SUPPORT] Print order lookup failed');
        return result({ status: 'unavailable' }, true);
      }
    },
  );

  server.registerTool(
    'record_print_support_request',
    {
      description:
        'Record one print support email retrieved from the authorized support inbox. Use the Gmail message ID, actual sender and receive time. Include other intents in additionalRequestTypes. Cancellation, address change and proof objection take priority and may place a protective fulfillment hold. A simple approval email is recorded as correspondence. For early release the purchaser can approve the current proof on their signed-in order page.',
      inputSchema: printSupportRequestSchema.shape,
      annotations: { idempotentHint: true, openWorldHint: false },
    },
    async (input) => {
      try {
        return result(await recordPrintSupportRequest(input, actor));
      } catch {
        console.error('[MCP PRINT SUPPORT] Recording print support request failed');
        return result({ status: 'unavailable' }, true);
      }
    },
  );
}
