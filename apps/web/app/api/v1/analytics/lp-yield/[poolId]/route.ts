import { poolFor, route } from '@/lib/server';
import { lpYield } from '@/lib/yield';

export const dynamic = 'force-dynamic';

/**
 * GET /api/v1/analytics/lp-yield/:poolId: premiums Vise LPs have earned, live from the chain.
 * The spec also names a historical backtest; no backtest dataset exists, so none is returned.
 */
export const GET = route(async (_request, { poolId }) => {
  const { pool, slots, options } = await poolFor(poolId);
  return {
    poolId: pool.poolId,
    blockNumber: pool.blockNumber,
    quoteCurrency: pool.quote,
    viseLp: lpYield(pool, slots, options),
    passiveLp: {
      swapFeesWhileOutOfRange: '0',
      note: 'A Uniswap position earns swap fees only while spot is inside its range. Every slot here was out of range when its option was sold.',
    },
    backtest: null,
  };
});
