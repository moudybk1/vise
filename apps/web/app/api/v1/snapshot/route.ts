import { getSnapshot, route, scheduleUpkeep } from '@/lib/server';

export const dynamic = 'force-dynamic';

/**
 * Everything the terminal renders, read at one block. Not part of the public REST spec.
 * `?after=<block>` asks for state at or after that block (used right after a transaction).
 * On testnets it also schedules the server's upkeep (see `scheduleUpkeep`).
 */
export const GET = route(async (request) => {
  const after = new URL(request.url).searchParams.get('after');
  const snapshot = await getSnapshot(after && /^\d{1,18}$/.test(after) ? BigInt(after) : undefined);
  scheduleUpkeep(snapshot);
  return snapshot;
});
