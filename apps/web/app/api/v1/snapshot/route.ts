import { getSnapshot, route } from '@/lib/server';

export const dynamic = 'force-dynamic';

/**
 * Everything the terminal renders, read at one block. Not part of the public REST spec.
 * `?after=<block>` asks for state at or after that block (used right after a transaction).
 */
export const GET = route((request) => {
  const after = new URL(request.url).searchParams.get('after');
  return getSnapshot(after && /^\d{1,18}$/.test(after) ? BigInt(after) : undefined);
});
