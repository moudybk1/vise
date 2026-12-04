import { ViseError, executeHedge } from '@vise-protocol/sdk';
import { agentKey, body, claimAgentRun, getCtx, getSnapshot, invalidateSnapshot, route } from '@/lib/server';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * POST /api/v1/demo/agent-hedge { direction, durationSeconds }: testnet only. Runs the autonomous
 * hedger once with the server's AGENT_PRIVATE_KEY: ENS policy, discovery, onchain quote, cap
 * check, approve, buy. Returns each step with its transaction hash.
 */
export const POST = route(async (request) => {
  const input = await body(request);
  const snapshot = await getSnapshot();
  if (!snapshot.demo) throw new ViseError('DEMO_DISABLED', 403, 'Demo controls are disabled on mainnet.');
  const key = agentKey();
  if (!key) {
    throw new ViseError('AGENT_NOT_CONFIGURED', 503, 'AGENT_PRIVATE_KEY is not set on the server, so the agent cannot sign.');
  }
  if (input.direction !== 'CALL' && input.direction !== 'PUT') {
    throw new ViseError('BAD_REQUEST', 400, 'direction must be CALL or PUT.');
  }
  const durationSeconds = Number(input.durationSeconds ?? snapshot.pool.minDuration);
  if (!Number.isInteger(durationSeconds) || durationSeconds < 1) {
    throw new ViseError('BAD_REQUEST', 400, 'durationSeconds must be a positive integer.');
  }
  claimAgentRun();
  try {
    return await executeHedge(await getCtx(), key, { direction: input.direction, durationSeconds });
  } finally {
    invalidateSnapshot();
  }
});
