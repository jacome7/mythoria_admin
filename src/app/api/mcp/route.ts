import { NextRequest, NextResponse } from 'next/server';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { createMcpServer } from '@/lib/mcp/server';
import { getMcpPrincipal } from '@/lib/mcp/auth';

import { SUPPORTED_PROTOCOL_VERSIONS } from '@modelcontextprotocol/sdk/types.js';
import { createLogger, format, transports } from 'winston';

const log = createLogger({
  format: format.json(),
  transports: [new transports.Console()],
  defaultMeta: { component: 'admin-mcp' },
});
const methods = new Set([
  'initialize',
  'notifications/initialized',
  'notifications/cancelled',
  'tools/list',
  'tools/call',
  'resources/list',
  'prompts/list',
  'ping',
]);
function classify(payload: unknown) {
  if (Array.isArray(payload)) return 'batch';
  const method =
    payload && typeof payload === 'object' && 'method' in payload ? payload.method : null;
  return typeof method === 'string' && methods.has(method) ? method : 'other';
}
export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  const principal = getMcpPrincipal(request);
  if (!principal) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  let payload: unknown;

  if (request.method === 'POST') {
    try {
      payload = await request.clone().json();
    } catch {
      log.warn('MCP request rejected', { reason: 'invalid_json', rpcCode: -32700 });
      return NextResponse.json(
        {
          jsonrpc: '2.0',
          error: { code: -32700, message: 'Parse error: Invalid JSON' },
          id: null,
        },
        { status: 400 },
      );
    }
  }

  const transport = new WebStandardStreamableHTTPServerTransport({
    enableJsonResponse: true,
    sessionIdGenerator: undefined,
  });
  const server = createMcpServer(principal);

  const version = request.headers.get('mcp-protocol-version');
  const method = classify(payload);
  const meta = {
    method,
    protocol:
      version === null
        ? 'absent'
        : SUPPORTED_PROTOCOL_VERSIONS.includes(version)
          ? version
          : 'unsupported',
  };
  let reason = 'none';
  transport.onerror = (error) => {
    reason = /unsupported protocol version/i.test(error.message)
      ? 'version'
      : /parse error/i.test(error.message)
        ? 'parse'
        : /accept|content-type/i.test(error.message)
          ? 'headers'
          : /invalid request/i.test(error.message)
            ? 'invalid_request'
            : 'transport';
  };

  try {
    await server.connect(transport);
    const response = await transport.handleRequest(request, { parsedBody: payload });
    const status = response.status;
    const rpcCode =
      status >= 400
        ? await response
            .clone()
            .json()
            .then((data: unknown) => {
              const code = (data as { error?: { code?: unknown } })?.error?.code;
              return typeof code === 'number' && Number.isSafeInteger(code) ? code : null;
            })
            .catch(() => null)
        : null;
    log.log(status >= 500 ? 'error' : status >= 400 ? 'warn' : 'info', 'MCP transport result', {
      ...meta,
      status,
      reason,
      rpcCode,
    });
    if (status === 400 && reason === 'version') {
      // Advertise supported dates without accepting an unnegotiated version or replaying a tool.
      return NextResponse.json(
        {
          jsonrpc: '2.0',
          id: null,
          error: {
            code: -32000,
            message: 'Unsupported protocol version. Initialize again using a supported version.',
            data: { supportedVersions: SUPPORTED_PROTOCOL_VERSIONS },
          },
        },
        { status: 400, headers: { 'Cache-Control': 'no-store' } },
      );
    }
    return response;
  } catch {
    log.error('MCP request failed', { ...meta, reason, rpcCode: -32603 });
    return NextResponse.json(
      {
        jsonrpc: '2.0',
        error: { code: -32603, message: 'Internal server error' },
        id: null,
      },
      { status: 500 },
    );
  } finally {
    // JSON responses are complete here; release the per-request protocol state.
    try {
      await server.close();
    } catch {
      log.error('MCP transport close failed', meta);
    }
  }
}

function rejectStreamingRequest(request: NextRequest) {
  if (!getMcpPrincipal(request)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  // Optional client GET streams would keep request-based Cloud Run billing active.
  // MCP clients support 405 here and continue using the stateless POST transport.
  return NextResponse.json(
    { error: 'Method not allowed. Use HTTP POST /api/mcp.' },
    {
      status: 405,
      headers: { Allow: 'POST', 'Cache-Control': 'no-store' },
    },
  );
}

export async function GET(request: NextRequest) {
  return rejectStreamingRequest(request);
}

export async function DELETE(request: NextRequest) {
  return rejectStreamingRequest(request);
}
