import { getSnapshot, route } from '@/lib/server';

export const dynamic = 'force-dynamic';

/** GET /api/v1/pools: every Vise-enabled pool this deployment serves. */
export const GET = route(async () => {
  const { pool, slots, deployment } = await getSnapshot();
  return {
    pools: [
      {
        poolId: pool.poolId,
        ens: deployment.poolEnsName,
        resolvedFrom: deployment.source,
        chainId: pool.chainId,
        hook: pool.hook,
        poolManager: pool.poolManager,
        baseCurrency: pool.base,
        quoteCurrency: pool.quote,
        fee: pool.key.fee,
        tickSpacing: pool.key.tickSpacing,
        spotTick: pool.spotTick,
        spotPrice: pool.spotPrice.toFixed(2),
        twapTick: pool.twapTick,
        twapPrice: pool.twapPrice.toFixed(2),
        twapWindowSeconds: pool.twapWindow,
        ewmaVolatility: pool.sigma.toFixed(4),
        volatilityFloor: pool.minSigma.toFixed(4),
        minDurationSeconds: pool.minDuration,
        maxDurationSeconds: pool.maxDuration,
        minPremium: pool.minPremium,
        paused: pool.paused,
        slots: {
          total: slots.length,
          available: slots.filter((slot) => slot.status === 'AVAILABLE').length,
          locked: slots.filter((slot) => slot.status === 'LOCKED').length,
        },
        blockNumber: pool.blockNumber,
      },
    ],
  };
});
