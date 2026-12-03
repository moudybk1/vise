import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { ViseError } from '@vise-protocol/sdk';
import { createViseMcpServer } from '../src/server.ts';

type SpecTool = { name: string; inputSchema: { properties: Record<string, unknown>; required: string[] } };
const spec = JSON.parse(
  readFileSync(new URL('../../../vise-protocol-docs/artifacts/mcp-tools.json', import.meta.url), 'utf8'),
) as { tools: SpecTool[] };

async function connect() {
  const server = createViseMcpServer(() => Promise.reject(new ViseError('NOT_CONFIGURED', 503, 'Not configured.')));
  const client = new Client({ name: 'test', version: '0.0.0' });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return client;
}

test('the tools match vise-protocol-docs/artifacts/mcp-tools.json', async () => {
  const client = await connect();
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((tool) => tool.name).sort(), spec.tools.map((tool) => tool.name).sort());
  for (const expected of spec.tools) {
    const actual = tools.find((tool) => tool.name === expected.name)!;
    const schema = actual.inputSchema as { properties: Record<string, unknown>; required?: string[] };
    assert.deepEqual([...(schema.required ?? [])].sort(), [...expected.inputSchema.required].sort(), expected.name);
    for (const property of Object.keys(expected.inputSchema.properties)) {
      assert.ok(property in schema.properties, `${expected.name} is missing input "${property}"`);
    }
  }
});

test('a tool reports a coded error instead of throwing when the server is not configured', async () => {
  const client = await connect();
  const result = await client.callTool({ name: 'vise_check_settlement', arguments: { optionId: 1 } });
  assert.equal(result.isError, true);
  const [first] = result.content as { type: string; text: string }[];
  assert.equal(JSON.parse(first!.text).error.code, 'NOT_CONFIGURED');
});
