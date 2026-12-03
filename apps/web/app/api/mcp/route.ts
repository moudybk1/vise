import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { createViseMcpServer } from '@vise-protocol/mcp-server';
import { getCtx } from '@/lib/server';

export const dynamic = 'force-dynamic';

/**
 * The Vise MCP server over Streamable HTTP, served by the web app so one deployment covers both.
 * Stateless: every request gets a fresh server, which is what a serverless function needs.
 */
async function handle(request: Request): Promise<Response> {
  const server = createViseMcpServer(getCtx);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  return transport.handleRequest(request);
}

export { handle as DELETE, handle as GET, handle as POST };
