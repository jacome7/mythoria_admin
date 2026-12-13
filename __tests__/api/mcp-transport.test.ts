/** @jest-environment node */

import { NextRequest } from 'next/server';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { DELETE, GET, POST } from '@/app/api/mcp/route';
import { POST as legacyMessages } from '@/app/api/mcp/messages/route';
import { createMcpServer } from '@/lib/mcp/server';

jest.mock('@/lib/mcp/server', () => ({ createMcpServer: jest.fn() }));

const endpoint = 'http://localhost:3001/api/mcp';
const credentials = {
  PRINT_SUPPORT_MCP_KEY: 'test-print-support-key',
  MCP_SECRET_KEY: 'test-admin-mcp-key',
  REFERRAL_MCP_MANAGEMENT_KEY: 'test-management-mcp-key',
  REFERRAL_MCP_FINANCE_KEY: 'test-finance-mcp-key',
};
const mockCreateServer = jest.mocked(createMcpServer);

function request(method: string, token?: string, payload?: unknown) {
  return new NextRequest(endpoint, {
    method,
    headers: {
      Accept: 'application/json, text/event-stream',
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
  });
}

describe('stateless MCP HTTP transport', () => {
  const savedCredentials = Object.fromEntries(
    Object.keys(credentials).map((key) => [key, process.env[key]]),
  );
  let closeSpies: jest.SpyInstance[];

  beforeEach(() => {
    Object.assign(process.env, credentials);
    closeSpies = [];
    mockCreateServer.mockReset();
    mockCreateServer.mockImplementation((principal) => {
      const server = new McpServer({ name: 'transport-test', version: '1.0.0' });
      server.registerTool(
        'read_identity',
        { description: 'Read the test principal' },
        async () => ({
          content: [{ type: 'text', text: principal!.id }],
        }),
      );
      closeSpies.push(jest.spyOn(server, 'close'));
      return server;
    });
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    for (const [key, value] of Object.entries(savedCredentials)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    jest.restoreAllMocks();
  });

  it.each([GET, POST, DELETE, legacyMessages])(
    'rejects missing and invalid credentials',
    async (handler) => {
      for (const token of [undefined, 'incorrect-test-key']) {
        const response = await handler(request(handler === GET ? 'GET' : 'POST', token));
        expect(response.status).toBe(401);
      }
      expect(mockCreateServer).not.toHaveBeenCalled();
    },
  );

  it.each([GET, DELETE])(
    'returns a finite 405 without allocating a protocol server',
    async (handler) => {
      const response = await handler(
        request(handler === GET ? 'GET' : 'DELETE', credentials.MCP_SECRET_KEY),
      );
      expect(response.status).toBe(405);
      expect(response.headers.get('allow')).toBe('POST');
      expect(response.headers.get('content-type')).toContain('application/json');
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(await response.json()).toHaveProperty('error');
      expect(mockCreateServer).not.toHaveBeenCalled();
    },
  );

  it('retires legacy message sessions without parsing or executing their payload', async () => {
    const response = await legacyMessages(request('POST', credentials.MCP_SECRET_KEY));
    expect(response.status).toBe(410);
    expect(await response.json()).toEqual({
      error: 'Legacy SSE transport has been retired. Use HTTP POST /api/mcp.',
    });
    expect(mockCreateServer).not.toHaveBeenCalled();
  });

  it('rejects malformed JSON before allocating a protocol server', async () => {
    const response = await POST(
      new NextRequest(endpoint, {
        method: 'POST',
        headers: { Authorization: `Bearer ${credentials.MCP_SECRET_KEY}` },
        body: '{',
      }),
    );
    expect(response.status).toBe(400);
    expect((await response.json()).error.code).toBe(-32700);
    expect(mockCreateServer).not.toHaveBeenCalled();
  });

  it('never logs client-controlled JSON fields or recovery tokens', async () => {
    const secret = 'recovery-secret-abcdefghijklmnopqrstuvwxyz';
    await POST(
      request('POST', credentials.MCP_SECRET_KEY, {
        jsonrpc: '2.0',
        id: secret,
        method: secret,
        [secret]: secret,
        params: { name: 'reserve_fiscal_document_recovery', arguments: { token: secret } },
      }),
    );
    expect(JSON.stringify(jest.mocked(console.log).mock.calls)).not.toContain(secret);
    expect(JSON.stringify(jest.mocked(console.error).mock.calls)).not.toContain(secret);
  });

  it('closes the protocol server when connecting fails', async () => {
    const server = new McpServer({ name: 'failure-test', version: '1.0.0' });
    jest.spyOn(server, 'connect').mockRejectedValue(new Error('test-secret-in-error'));
    const close = jest.spyOn(server, 'close');
    mockCreateServer.mockReturnValue(server);
    const response = await POST(
      request('POST', credentials.MCP_SECRET_KEY, {
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/list',
      }),
    );
    expect(response.status).toBe(500);
    expect(JSON.stringify(jest.mocked(console.error).mock.calls)).not.toContain(
      'test-secret-in-error',
    );
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('discovers and calls only the print support tools through the authenticated route', async () => {
    mockCreateServer.mockImplementation(
      jest.requireActual<typeof import('@/lib/mcp/server')>('@/lib/mcp/server').createMcpServer,
    );
    const rpc = (method: string, params?: unknown) =>
      POST(
        request('POST', credentials.PRINT_SUPPORT_MCP_KEY, {
          jsonrpc: '2.0',
          id: 1,
          method,
          params,
        }),
      ).then((response) => response.json());
    const inventory = await rpc('tools/list');
    expect(inventory.result.tools.map((tool: { name: string }) => tool.name).sort()).toEqual([
      'get_print_order_support_context',
      'record_print_support_request',
    ]);
    const missingReference = await rpc('tools/call', {
      name: 'get_print_order_support_context',
      arguments: { senderEmail: 'customer@example.com' },
    });
    expect(JSON.parse(missingReference.result.content[0].text)).toEqual({
      status: 'needs_reference',
    });
    const denied = await rpc('tools/call', { name: 'update_ticket_status', arguments: {} });
    expect(denied.error ?? denied.result?.isError).toBeTruthy();
  });

  it.each([
    ['admin', credentials.MCP_SECRET_KEY, 'legacy-admin'],
    ['print support', credentials.PRINT_SUPPORT_MCP_KEY, 'print-support'],
    ['management', credentials.REFERRAL_MCP_MANAGEMENT_KEY, 'referral-management'],
    ['finance', credentials.REFERRAL_MCP_FINANCE_KEY, 'referral-finance'],
  ])(
    'supports SDK initialization, optional GET, tool discovery and a read-only call for %s',
    async (_name, token, identity) => {
      const getStatuses: number[] = [];
      const responses: Response[] = [];
      const transport = new StreamableHTTPClientTransport(new URL(endpoint), {
        requestInit: { headers: { Authorization: `Bearer ${token}` } },
        fetch: async (input, init) => {
          const req = new NextRequest(input instanceof Request ? input : input.toString(), {
            ...init,
            signal: init?.signal ?? undefined,
          });
          const response = await (req.method === 'GET'
            ? GET(req)
            : req.method === 'DELETE'
              ? DELETE(req)
              : POST(req));
          if (req.method === 'GET') getStatuses.push(response.status);
          else responses.push(response);
          return response;
        },
      });
      const client = new Client({ name: 'transport-test-client', version: '1.0.0' });
      try {
        await client.connect(transport);
        const tools = await client.listTools();
        expect(tools.tools.map((tool) => tool.name)).toContain('read_identity');
        const result = await client.callTool({ name: 'read_identity', arguments: {} });
        expect(result.content).toEqual([{ type: 'text', text: identity }]);
        expect(getStatuses).toEqual([405]);
        expect(transport.sessionId).toBeUndefined();
        for (const response of responses) {
          expect(response.headers.get('mcp-session-id')).toBeNull();
          expect(response.headers.get('content-type')).not.toBe('text/event-stream');
        }
        expect(mockCreateServer.mock.calls.every(([principal]) => principal?.id === identity)).toBe(
          true,
        );
        expect(closeSpies.length).toBeGreaterThanOrEqual(4);
        for (const close of closeSpies) expect(close).toHaveBeenCalledTimes(1);
      } finally {
        await client.close();
      }
    },
  );
});

it('advertises negotiation dates for unsupported protocol versions without echoing the header', async () => {
  const original = process.env.MCP_SECRET_KEY;
  process.env.MCP_SECRET_KEY = credentials.MCP_SECRET_KEY;
  try {
    mockCreateServer.mockImplementation(() => new McpServer({ name: 'fixture', version: '1' }));
    const req = request('POST', credentials.MCP_SECRET_KEY, {
      jsonrpc: '2.0',
      method: 'tools/list',
      id: 1,
    });
    req.headers.set('mcp-protocol-version', 'secret-unsupported-date');
    const response = await POST(req);
    expect(response.status).toBe(400);
    const data = await response.json();
    expect(data.error.data.supportedVersions).toContain('2025-03-26');
    expect(JSON.stringify(data)).not.toContain('secret-unsupported-date');
  } finally {
    if (original === undefined) delete process.env.MCP_SECRET_KEY;
    else process.env.MCP_SECRET_KEY = original;
  }
});
