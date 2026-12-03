import { getEns, route } from '@/lib/server';

export const dynamic = 'force-dynamic';

/** The pool and agent names' text records, read live. `?refresh=1` skips the 30 second cache. */
export const GET = route((request) => getEns(new URL(request.url).searchParams.has('refresh')));
