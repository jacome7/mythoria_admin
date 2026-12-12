/** @jest-environment node */

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerPrintSupportTools } from '@/lib/mcp/print-support';
import { callPrintDomain } from '@/services/print';
import { recordPrintSupportRequest } from '@/services/print-support';

jest.mock('@/services/print', () => ({ callPrintDomain: jest.fn() }));
jest.mock('@/services/print-support', () => ({
  ...jest.requireActual('@/services/print-support'),
  recordPrintSupportRequest: jest.fn(),
}));

const lookup = jest.mocked(callPrintDomain);
const record = jest.mocked(recordPrintSupportRequest);
const senderEmail = 'purchaser@example.test';
const order = {
  printRequestId: '0123abcd-cade-4123-a567-234567890123',
  ticketId: '12345678-4321-4123-a567-234567890123',
  orderNumber: '0123ABCD',
  orderUrl: 'https://mythoria.pt/pt-PT/print-orders/0123abcd-cade-4123-a567-234567890123',
  product: 'a5',
  binding: 'hardcover',
  copies: 1,
  deliveryPriority: 'faster',
  fasterDeliveryCredits: 9,
  status: 'shipped',
  requestedAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-03T11:00:00.000Z',
  proof: { version: 2, state: 'available', sentAt: '2026-12-02T10:00:00.000Z' },
  tracking: [{ carrier: 'Test carrier', number: 'TRACK-1', url: null }],
};

describe('print support MCP tools', () => {
  let server: McpServer;
  let client: Client;

  beforeEach(async () => {
    lookup.mockReset();
    record.mockReset();
    server = new McpServer({ name: 'print-support-test', version: '1.0.0' });
    registerPrintSupportTools(server, 'print-support');
    client = new Client({ name: 'ops-test', version: '1.0.0' });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    await client.connect(clientTransport);
  });

  afterEach(async () => {
    await client.close();
    await server.close();
  });

  async function context(args: Record<string, unknown>) {
    return client.callTool({ name: 'get_print_order_support_context', arguments: args });
  }

  it('exposes an exact read and a separate triage tool', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual([
      'get_print_order_support_context',
      'record_print_support_request',
    ]);
    expect(tools[0].annotations?.readOnlyHint).toBe(true);
    expect(tools[1].annotations?.readOnlyHint).toBeUndefined();
  });

  it('normalizes the exact reference and sender and strips extra sensitive fields', async () => {
    lookup.mockResolvedValue({
      ...order,
      purchaserEmail: senderEmail,
      delivery: { name: 'Sample customer' },
      proof: { ...order.proof, interiorUrl: 'https://storage.example.test/signed-proof' },
    });
    const response = await context({
      senderEmail: senderEmail.toUpperCase(),
      orderReference: ' 0123ABCD ',
    });

    expect(lookup).toHaveBeenCalledWith(
      'getSupportPrintOrder',
      { purchaserEmail: senderEmail, orderReference: '0123abcd' },
      'print-support@mcp.mythoria.invalid',
    );
    expect(response.content).toEqual([
      { type: 'text', text: JSON.stringify({ status: 'found', order }) },
    ]);
  });

  it('asks for an exact order reference without searching by email alone', async () => {
    const response = await context({ senderEmail });
    expect(response.content).toEqual([{ type: 'text', text: '{"status":"needs_reference"}' }]);
    expect(lookup).not.toHaveBeenCalled();
  });

  it('handles a response from before delivery priority was added', async () => {
    lookup.mockResolvedValue({
      ...order,
      deliveryPriority: undefined,
      fasterDeliveryCredits: undefined,
    });
    const response = await context({ senderEmail, orderReference: '0123ABCD' });

    expect(response.content).toEqual([
      {
        type: 'text',
        text: JSON.stringify({
          status: 'found',
          order: { ...order, deliveryPriority: 'normal', fasterDeliveryCredits: 0 },
        }),
      },
    ]);
  });

  it('does not disclose unmatched order data', async () => {
    lookup.mockResolvedValue(null);
    const response = await context({ senderEmail, orderReference: '#4321' });
    expect(response.content).toEqual([{ type: 'text', text: '{"status":"unmatched"}' }]);
  });

  it('rejects substring references before contacting the WebApp', async () => {
    expect((await context({ senderEmail, orderReference: '0123' })).isError).toBe(true);
    expect(lookup).not.toHaveBeenCalled();
  });

  it('passes the normalized inbox metadata and compound request through once', async () => {
    const outcome = {
      outcome: 'hold_applied',
      ticketId: order.ticketId,
      duplicate: false,
    } as const;
    record.mockResolvedValue(outcome);
    const response = await client.callTool({
      name: 'record_print_support_request',
      arguments: {
        senderEmail,
        sourceMessageId: 'message-1',
        receivedAt: '2026-12-03T11:00:00+01:00',
        orderReference: '0123ABCD',
        requestType: 'proof_objection',
        additionalRequestTypes: ['tracking', 'cancellation'],
        proofVersion: 2,
      },
    });

    expect(record).toHaveBeenCalledTimes(1);
    expect(record).toHaveBeenCalledWith(
      {
        senderEmail,
        sourceMessageId: 'message-1',
        receivedAt: '2026-12-03T10:00:00.000Z',
        orderReference: '0123abcd',
        requestType: 'proof_objection',
        additionalRequestTypes: ['tracking', 'cancellation'],
        proofVersion: 2,
      },
      'print-support',
    );
    expect(response.content).toEqual([{ type: 'text', text: JSON.stringify(outcome) }]);
  });
});
