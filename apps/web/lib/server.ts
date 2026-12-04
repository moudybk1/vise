import {
  ViseError,
  addressOfKey,
  chainFor,
  createContext,
  loadConfig,
  newActivityCursor,
  readEnsRecords,
  readHistogram,
  readOptions,
  readPool,
  readSlots,
  syncActivity,
  toViseError,
  AGENT_RECORD_KEYS,
  POOL_RECORD_KEYS,
  type Activity,
  type ActivityCursor,
  type ConfigResult,
  type Ctx,
  type EnsRecords,
  type HistogramBin,
  type Option,
  type Pool,
  type Slot,
} from '@vise-protocol/sdk';
import { isHex, size, type Address, type Hex } from 'viem';

// Server-only data layer: one cached chain snapshot shared by every API route ("Lean Mode" in
// the protocol docs: no database, no indexer).

export type Snapshot = {
  pool: Pool;
  slots: Slot[];
  options: Option[];
  histogram: HistogramBin[];
  activity: Activity[];
  /** Oldest block the activity feed covers, or null when the event scan failed */
  activityFromBlock: string | null;
  activityError: string | null;
  deployment: { source: 'ens' | 'env'; poolEnsName: string | null; agentEnsName: string | null };
  explorerUrl: string | null;
  swapRouter: Address | null;
  /** The server-side hedging agent's wallet, when AGENT_PRIVATE_KEY is set */
  agentAddress: Address | null;
  /** Mint, shock and agent controls are offered on every chain except mainnet */
  demo: boolean;
};

type Cached<T> = { at: number; promise: Promise<T> };
type Store = {
  ctx?: Cached<Ctx>;
  snapshot?: Cached<Snapshot>;
  ens?: Cached<{ pool: EnsRecords | null; agent: EnsRecords | null }>;
  cursor?: ActivityCursor;
  cursorKey?: string;
  lastAgentRun?: number;
};
// Survives hot reloads and is shared across route bundles.
const store = ((globalThis as { __vise?: Store }).__vise ??= {});

function cached<T>(key: 'ctx' | 'snapshot' | 'ens', ttlMs: number, load: () => Promise<T>): Promise<T> {
  const slot = store[key] as Cached<T> | undefined;
  if (slot && Date.now() - slot.at < ttlMs) return slot.promise;
  const promise = load();
  (store[key] as Cached<T>) = { at: Date.now(), promise };
  // A failed load is not cached: the next request retries.
  promise.catch(() => {
    if ((store[key] as Cached<T> | undefined)?.promise === promise) delete store[key];
  });
  return promise;
}

export function getSetup(): ConfigResult {
  return loadConfig(process.env);
}

/** The hook and pool are re-resolved from ENS every 30 seconds. */
export function getCtx(): Promise<Ctx> {
  const setup = getSetup();
  if (!setup.ok) {
    const problems = [...setup.missing.map((name) => `${name} is not set`), ...setup.invalid];
    return Promise.reject(new ViseError('NOT_CONFIGURED', 503, `This deployment is not configured: ${problems.join('; ')}.`));
  }
  return cached('ctx', 30_000, () => createContext(setup.config));
}

export function agentKey(): Hex | null {
  const key = process.env.AGENT_PRIVATE_KEY?.trim();
  return key && isHex(key) && size(key) === 32 ? key : null;
}

/**
 * Everything the terminal shows, read at one block. Cached for 3 seconds. `minBlock` drops a
 * cached snapshot older than that block, so a client that just mined a transaction sees it.
 */
export async function getSnapshot(minBlock?: bigint): Promise<Snapshot> {
  if (minBlock !== undefined && store.snapshot) {
    const held = store.snapshot;
    const current = await held.promise.catch(() => null);
    // At most one forced re-read a second: `after` comes from the client and must not switch the cache off.
    const fresh = Date.now() - held.at < 1_000;
    if (current && BigInt(current.pool.blockNumber) < minBlock && !fresh && store.snapshot === held) delete store.snapshot;
  }
  return cached('snapshot', 3_000, async () => {
    try {
      const ctx = await getCtx();
      const pool = await readPool(ctx);
      const options = await readOptions(ctx.client, pool);
      const slots = await readSlots(ctx.client, pool, options);

      const cursorKey = `${pool.chainId}:${pool.hook}`;
      if (store.cursorKey !== cursorKey) {
        store.cursor = newActivityCursor();
        store.cursorKey = cursorKey;
      }
      const cursor = store.cursor!;
      const [histogram, activityError] = await Promise.all([
        readHistogram(ctx.client, pool, slots, options),
        syncActivity(ctx.client, pool.hook, cursor, BigInt(pool.blockNumber), ctx.config.deployBlock).then(
          () => null,
          (error: unknown) => toViseError(error).message,
        ),
      ]);

      // The hook can serve several pools: keep this pool's events.
      const slotIds = new Set(slots.map((slot) => String(slot.id)));
      const optionIds = new Set(options.map((option) => String(option.id)));
      const activity = cursor.entries.filter(({ args }) => {
        if (typeof args.poolId === 'string') return args.poolId.toLowerCase() === pool.poolId.toLowerCase();
        if (typeof args.slotId === 'string') return slotIds.has(args.slotId);
        if (typeof args.optionId === 'string') return optionIds.has(args.optionId);
        return true;
      });

      const key = agentKey();
      return {
        pool,
        slots,
        options,
        histogram,
        activity,
        activityFromBlock: cursor.fromBlock?.toString() ?? null,
        activityError,
        deployment: {
          source: ctx.deployment.source,
          poolEnsName: ctx.config.ensPoolName,
          agentEnsName: ctx.config.ensAgentName,
        },
        explorerUrl: chainFor(pool.chainId).blockExplorers?.default.url ?? null,
        swapRouter: ctx.config.swapRouter,
        agentAddress: key ? addressOfKey(key) : null,
        demo: pool.chainId !== 1,
      };
    } catch (error) {
      throw toViseError(error);
    }
  });
}

/** ENS text records for the pool and agent names, read live. 30 second cache; `refresh` bypasses it. */
export async function getEns(refresh = false) {
  if (refresh) delete store.ens;
  return cached('ens', 30_000, async () => {
    const ctx = await getCtx();
    const { ensPoolName, ensAgentName } = ctx.config;
    const [pool, agent] = await Promise.all([
      ensPoolName ? readEnsRecords(ctx, ensPoolName, POOL_RECORD_KEYS) : null,
      ensAgentName ? readEnsRecords(ctx, ensAgentName, AGENT_RECORD_KEYS) : null,
    ]);
    return { pool, agent };
  });
}

/** One server-signed agent run at a time, at most every 15 seconds. */
export function claimAgentRun() {
  const now = Date.now();
  if (store.lastAgentRun && now - store.lastAgentRun < 15_000) {
    throw new ViseError('AGENT_BUSY', 429, 'The agent ran a moment ago. Try again in a few seconds.');
  }
  store.lastAgentRun = now;
}

export function invalidateSnapshot() {
  delete store.snapshot;
}

type Handler = (request: Request, params: Record<string, string>) => Promise<unknown>;

/** Wraps a route handler: JSON out, `{ error: { code, message } }` with the right status on failure. */
export function route(handler: Handler) {
  return async (request: Request, context: { params: Promise<Record<string, string>> }) => {
    try {
      return Response.json(await handler(request, await context.params), {
        headers: { 'Cache-Control': 'no-store' },
      });
    } catch (cause) {
      const error = toViseError(cause);
      return Response.json({ error: { code: error.code, message: error.message } }, { status: error.status });
    }
  };
}

export async function body(request: Request): Promise<Record<string, unknown>> {
  try {
    const parsed: unknown = await request.json();
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
  } catch {
    // fall through
  }
  throw new ViseError('BAD_REQUEST', 400, 'The request body must be a JSON object.');
}

/** The single configured pool, checked against a `:poolId` path segment. */
export async function poolFor(poolId: string | undefined): Promise<Snapshot> {
  const snapshot = await getSnapshot();
  if (poolId && poolId.toLowerCase() !== snapshot.pool.poolId.toLowerCase()) {
    throw new ViseError('POOL_NOT_FOUND', 404, `Pool ${poolId} is not served here. Available: ${snapshot.pool.poolId}.`);
  }
  return snapshot;
}
