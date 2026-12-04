import { ViseError, checkSettlement } from '@vise-protocol/sdk';
import { getCtx, route } from '@/lib/server';

export const dynamic = 'force-dynamic';

/** GET /api/v1/options/:optionId: locked collateral, live payoff against the TWAP, expiry countdown. */
export const GET = route(async (_request, { optionId }) => {
  if (!/^\d{1,15}$/.test(optionId ?? '')) throw new ViseError('BAD_REQUEST', 400, 'optionId must be a positive integer.');
  return checkSettlement(await getCtx(), { optionId: Number(optionId) });
});
