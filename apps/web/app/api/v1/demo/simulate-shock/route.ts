import { ViseError, buildShock, readAccount } from '@vise-protocol/sdk';
import { isAddress } from 'viem';
import { body, getCtx, getSnapshot, route } from '@/lib/server';

export const dynamic = 'force-dynamic';

/**
 * POST /api/v1/demo/simulate-shock { percent, account }: testnet only. Returns the unsigned
 * transactions (mint, approve, swap) that push spot by `percent`; the caller's wallet signs them.
 * The spec describes a server-executed swap; building it for the caller keeps keys off the server.
 */
export const POST = route(async (request) => {
  const input = await body(request);
  const snapshot = await getSnapshot();
  if (!snapshot.demo) throw new ViseError('DEMO_DISABLED', 403, 'Demo controls are disabled on mainnet.');
  if (!snapshot.swapRouter) {
    throw new ViseError('NOT_CONFIGURED', 503, 'SWAP_ROUTER_ADDRESS is not set, so no swap can be built.');
  }
  if (typeof input.account !== 'string' || !isAddress(input.account)) {
    throw new ViseError('BAD_REQUEST', 400, 'account must be the address that will sign the swap.');
  }
  const ctx = await getCtx();
  const account = await readAccount(ctx.client, snapshot.pool, input.account, snapshot.swapRouter);
  return buildShock(snapshot.pool, snapshot.histogram, snapshot.swapRouter, Number(input.percent), account);
});
