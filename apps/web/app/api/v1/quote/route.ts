import { ViseError, assertPolicy, quoteOption } from '@vise-protocol/sdk';
import { isAddress } from 'viem';
import { body, getCtx, poolFor, route } from '@/lib/server';

export const dynamic = 'force-dynamic';

/**
 * POST /api/v1/quote: a live onchain premium quote with its fee breakdown, the buyer's ENSIP-26
 * cap check and unsigned buyOption() calldata. Nothing is signed here.
 */
export const POST = route(async (request) => {
  const input = await body(request);
  if (typeof input.poolId === 'string') await poolFor(input.poolId);
  if (input.buyerEns !== undefined && typeof input.buyerEns !== 'string') {
    throw new ViseError('BAD_REQUEST', 400, 'buyerEns must be a string.');
  }
  if (input.buyerAddress !== undefined && !(typeof input.buyerAddress === 'string' && isAddress(input.buyerAddress))) {
    throw new ViseError('BAD_REQUEST', 400, 'buyerAddress must be an address.');
  }
  const quote = await quoteOption(await getCtx(), {
    slotId: Number(input.slotId),
    durationSeconds: Number(input.durationSeconds),
    ...(input.buyerEns ? { buyerEns: input.buyerEns } : {}),
    ...(input.buyerAddress ? { buyerAddress: input.buyerAddress } : {}),
  });
  // 422 EXCEEDS_ENSIP26_CAP when the premium is above the buyer's agent.maxPremiumUsd.
  assertPolicy(quote, null);
  return quote;
});
