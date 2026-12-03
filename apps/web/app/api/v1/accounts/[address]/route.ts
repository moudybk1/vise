import { ViseError, readAccount } from '@vise-protocol/sdk';
import { isAddress } from 'viem';
import { getCtx, getSnapshot, route } from '@/lib/server';

export const dynamic = 'force-dynamic';

/** Balances, allowances and claimable amounts for one wallet. Not part of the public REST spec. */
export const GET = route(async (_request, { address }) => {
  if (!address || !isAddress(address)) throw new ViseError('BAD_REQUEST', 400, 'Not an address.');
  const [ctx, snapshot] = await Promise.all([getCtx(), getSnapshot()]);
  return readAccount(ctx.client, snapshot.pool, address, snapshot.swapRouter);
});
