import { ViseError } from '@vise-protocol/sdk';
import { poolFor, route } from '@/lib/server';

export const dynamic = 'force-dynamic';

const TYPES = ['CALL', 'PUT'];
const STATUSES = ['AVAILABLE', 'LOCKED', 'IN_RANGE', 'CLOSED'];

/** GET /api/v1/pools/:poolId/slots?type=CALL|PUT&status=AVAILABLE|LOCKED */
export const GET = route(async (request, { poolId }) => {
  const { pool, slots } = await poolFor(poolId);
  const query = new URL(request.url).searchParams;
  const type = query.get('type')?.toUpperCase();
  const status = query.get('status')?.toUpperCase();
  if (type && !TYPES.includes(type)) throw new ViseError('BAD_REQUEST', 400, 'type must be CALL or PUT.');
  if (status && !STATUSES.includes(status)) {
    throw new ViseError('BAD_REQUEST', 400, `status must be one of ${STATUSES.join(', ')}.`);
  }
  return {
    poolId: pool.poolId,
    spotPrice: pool.spotPrice.toFixed(2),
    blockNumber: pool.blockNumber,
    slots: slots.filter((slot) => (!type || slot.optionType === type) && (!status || slot.status === status)),
  };
});
