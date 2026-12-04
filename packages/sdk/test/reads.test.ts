import assert from 'node:assert/strict';
import { test } from 'node:test';
import { encodeAbiParameters, encodeEventTopics, type PublicClient } from 'viem';
import { viseHookAbi } from '../src/abi.ts';
import { newActivityCursor, syncActivity } from '../src/reads.ts';

const hook = '0x0000000000000000000000000000000000000001';
const poolId = `0x${'ab'.repeat(32)}` as const;

/** A client whose getLogs answers with one OracleUpdated per block in the range. */
function fakeClient(): PublicClient {
  return {
    getLogs: async ({ fromBlock, toBlock }: { fromBlock: bigint; toBlock: bigint }) => {
      const logs = [];
      for (let block = fromBlock; block <= toBlock; block++) {
        logs.push({
          address: hook,
          topics: encodeEventTopics({ abi: viseHookAbi, eventName: 'OracleUpdated', args: { poolId } }),
          data: encodeAbiParameters([{ type: 'int24' }, { type: 'uint128' }], [100, 1n]),
          blockNumber: block,
          logIndex: 0,
          transactionHash: `0x${block.toString(16).padStart(64, '0')}`,
          blockHash: `0x${'00'.repeat(32)}`,
          transactionIndex: 0,
          removed: false,
        });
      }
      return logs;
    },
    getBlock: async ({ blockNumber }: { blockNumber: bigint }) => ({ timestamp: blockNumber * 12n }),
  } as unknown as PublicClient;
}

test('overlapping scans keep each event once and never move the cursor back', async () => {
  const client = fakeClient();
  const cursor = newActivityCursor();
  await syncActivity(client, hook, cursor, 10n, 1n);
  // Two snapshot loads that started from the same cursor, finishing newest first.
  await Promise.all([syncActivity(client, hook, cursor, 14n, 1n), syncActivity(client, hook, cursor, 12n, 1n)]);
  const ids = cursor.entries.map((entry) => entry.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(ids.length, 14);
  assert.equal(cursor.scannedTo, 14n);
});
