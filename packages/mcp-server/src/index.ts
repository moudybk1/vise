#!/usr/bin/env node
// @vise-protocol/mcp-server
//   node src/index.ts          stdio transport, for an agent that spawns the server
//   node src/index.ts --http   Streamable HTTP on MCP_PORT (default 3333): POST /mcp, GET /health
import '@vise-protocol/sdk/env';
import { createServer } from 'node:http';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { ViseError, createContext, loadConfig, type Ctx } from '@vise-protocol/sdk';
import { createViseMcpServer } from './server.ts';

// The hook and pool are re-resolved from ENS every 30 seconds.
let cache: { at: number; ctx: Promise<Ctx> } | null = null;
function getCtx(): Promise<Ctx> {
  const setup = loadConfig(process.env);
  if (!setup.ok) {
    const problems = [...setup.missing.map((name) => `${name} is not set`), ...setup.invalid];
    return Promise.reject(new ViseError('NOT_CONFIGURED', 503, `Not configured: ${problems.join('; ')}.`));
  }
  if (!cache || Date.now() - cache.at > 30_000) {
    const ctx = createContext(setup.config);
    cache = { at: Date.now(), ctx };
    ctx.catch(() => {
      if (cache?.ctx === ctx) cache = null;
    });
  }
  return cache.ctx;
}

if (process.argv.includes('--http')) {
  const port = Number(process.env.MCP_PORT ?? 3333);
  createServer(async (request, response) => {
    const path = new URL(request.url ?? '/', 'http://localhost').pathname;
    if (path === '/health') {
      const configured = loadConfig(process.env).ok;
      response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ status: 'ok', configured }));
      return;
    }
    if (path !== '/mcp') {
      response.writeHead(404, { 'content-type': 'application/json' }).end(JSON.stringify({ error: 'Not found. Use POST /mcp.' }));
      return;
    }
    // Stateless: a fresh server and transport per request, so any instance can answer.
    const server = createViseMcpServer(getCtx);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    response.on('close', () => {
      void transport.close();
      void server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(request, response);
    } catch (error) {
      console.error(error);
      if (!response.headersSent) response.writeHead(500).end();
    }
  }).listen(port, () => {
    console.error(`Vise MCP server listening on http://localhost:${port}/mcp (health: /health)`);
  });
} else {
  // stdout carries the protocol; anything human-readable goes to stderr.
  await createViseMcpServer(getCtx).connect(new StdioServerTransport());
  console.error('Vise MCP server running on stdio');
}
