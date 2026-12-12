import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerMcpTools } from './tools';
import { registerReferralMcpTools } from './referrals';
import { registerPrintSupportTools } from './print-support';
import type { McpPrincipal } from './auth';

/** One MCP protocol stack per HTTP request, isolated to the authenticated principal. */
export function createMcpServer(principal?: McpPrincipal): McpServer {
  const server = new McpServer({
    name: 'mythoria_admin',
    version: '1.0.0',
  });

  if (!principal || principal.legacy)
    registerMcpTools(
      server,
      principal?.legacy && principal.id === 'legacy-admin' ? principal.id : undefined,
    );
  if (principal?.id === 'print-support' || (principal?.legacy && principal.id === 'legacy-admin'))
    registerPrintSupportTools(server, principal.id);
  else if (principal && !principal.legacy) registerReferralMcpTools(server, principal.actor);

  return server;
}
