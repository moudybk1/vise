import {
  encodeAbiParameters,
  erc20Abi,
  keccak256,
  parseEventLogs,
  type Address,
  type Hex,
  type Log,
  type PublicClient,
} from 'viem';
import { poolManagerAbi, viseHookAbi } from './abi.ts';
import { ViseError, type Ctx } from './chain.ts';
import { floorTick, otmPercent, tickToPrice, type OptionKind, type PriceFrame } from './math.ts';
import type {
  AccountState,
  Activity,
  HistogramBin,
  Option,
  OptionStatus,
  Pool,
  Slot,
  SlotStatus,
  Token,
} from './types.ts';

const KINDS: OptionKind[] = ['CALL', 'PUT'];
const OPTION_STATUS: (OptionStatus | null)[] = [null, 'ACTIVE', 'SETTLED_ITM', 'SETTLED_OTM'];
const Q192 = 2n ** 192n;

export function frameOf(pool: Pick<Pool, 'quoteIsCurrency1' | 'base' | 'quote'>): PriceFrame {
  return {
    quoteIsCurrency1: pool.quoteIsCurrency1,
    baseDecimals: pool.base.decimals,
    quoteDecimals: pool.quote.decimals,
  };
}

/** Mirrors VisePricing.quoteValueOfBase. */
export function quoteValueOfBase(baseAmount: bigint, sqrtPriceX96: bigint, quoteIsCurrency1: boolean): bigint {
  const squared = sqrtPriceX96 * sqrtPriceX96;
  return quoteIsCurrency1 ? (baseAmount * squared) / Q192 : (baseAmount * Q192) / squared;
}

const tokens = new Map<string, Token>();

async function readToken(client: PublicClient, address: Address): Promise<Token> {
  const cacheKey = `${client.chain?.id}:${address.toLowerCase()}`;
  const cached = tokens.get(cacheKey);
  if (cached) return cached;
  const [symbol, decimals] = await Promise.all([
    client.readContract({ address, abi: erc20Abi, functionName: 'symbol' }),
    client.readContract({ address, abi: erc20Abi, functionName: 'decimals' }),
  ]);
  const token = { address, symbol, decimals };
  tokens.set(cacheKey, token);
  return token;
}

/** Pool configuration and live state, all read at one block. */
export async function readPool(ctx: Pick<Ctx, 'client' | 'deployment'>): Promise<Pool> {
  const { client } = ctx;
  const { hook, poolId } = ctx.deployment;
  const block = await client.getBlock();
  const at = { address: hook, abi: viseHookAbi, blockNumber: block.number } as const;

  const [cfg, key, state, paused, poolManager] = await Promise.all([
    client.readContract({ ...at, functionName: 'poolConfigs', args: [poolId] }),
    client.readContract({ ...at, functionName: 'poolKeys', args: [poolId] }),
    client.readContract({ ...at, functionName: 'getPoolState', args: [poolId] }),
    client.readContract({ ...at, functionName: 'paused' }),
    client.readContract({ ...at, functionName: 'poolManager' }),
  ]);
  const [baseAddress, quoteAddress, quoteIsCurrency1, initialized, twapWindow, minSigmaX18, minPremium, minNotional] =
    cfg;
  if (!initialized) {
    throw new ViseError('POOL_NOT_FOUND', 404, `Pool ${poolId} is not initialized on the hook at ${hook}.`);
  }
  const [base, quote] = await Promise.all([readToken(client, baseAddress), readToken(client, quoteAddress)]);
  const frame = { quoteIsCurrency1, baseDecimals: base.decimals, quoteDecimals: quote.decimals };
  const [sqrtPriceX96, spotTick, twapTick, liquidity, , sigmaX18] = state;

  return {
    chainId: client.chain?.id ?? 0,
    hook,
    poolManager,
    poolId,
    key: { currency0: key[0], currency1: key[1], fee: key[2], tickSpacing: key[3], hooks: key[4] },
    base,
    quote,
    quoteIsCurrency1,
    twapWindow,
    minDuration: cfg[8],
    maxDuration: cfg[9],
    minSigma: Number(minSigmaX18) / 1e18,
    minPremium: minPremium.toString(),
    minSlotNotional: minNotional.toString(),
    paused,
    sqrtPriceX96: sqrtPriceX96.toString(),
    spotTick,
    twapTick,
    spotPrice: tickToPrice(spotTick, frame),
    twapPrice: tickToPrice(twapTick, frame),
    liquidity: liquidity.toString(),
    sigma: Number(sigmaX18) / 1e18,
    blockNumber: block.number.toString(),
    blockTime: Number(block.timestamp),
  };
}

function tokenOf(pool: Pool, address: Address): Token {
  return address.toLowerCase() === pool.base.address.toLowerCase() ? pool.base : pool.quote;
}

// ponytail: every option and slot is re-read on each snapshot (two eth_calls each, batched through
// Multicall3). Fine for a demo pool with tens of slots; index the events once there are thousands.
export async function readOptions(client: PublicClient, pool: Pool): Promise<Option[]> {
  const at = { address: pool.hook, abi: viseHookAbi, blockNumber: BigInt(pool.blockNumber) } as const;
  const frame = frameOf(pool);
  const next = await client.readContract({ ...at, functionName: 'nextOptionId' });

  const options = await Promise.all(
    Array.from({ length: Number(next) - 1 }, async (_, index): Promise<Option | null> => {
      const id = index + 1;
      const o = await client.readContract({ ...at, functionName: 'options', args: [BigInt(id)] });
      const status = OPTION_STATUS[o[13]];
      if (!status || o[1].toLowerCase() !== pool.poolId.toLowerCase()) return null;

      let live: Option['live'] = null;
      if (status === 'ACTIVE') {
        const [twapTick, buyerPayoff, lpReturn, expired] = await client.readContract({
          ...at,
          functionName: 'previewSettlement',
          args: [BigInt(id)],
        });
        live = {
          twapTick,
          twapPrice: tickToPrice(twapTick, frame),
          buyerPayoff: buyerPayoff.toString(),
          lpReturn: lpReturn.toString(),
          expired,
        };
      }
      return {
        id,
        slotId: Number(o[0]),
        buyer: o[2],
        buyerEnsNode: o[3],
        optionType: KINDS[o[4]]!,
        strikeTick: o[5],
        strikePrice: tickToPrice(o[5], frame),
        collateral: { token: tokenOf(pool, o[6]), amount: o[7].toString() },
        premiumPaid: o[8].toString(),
        keeperBounty: o[9].toString(),
        createdAt: Number(o[10]),
        expiry: Number(o[11]),
        settleInQuote: o[12],
        status,
        live,
      };
    }),
  );
  return options.filter((option): option is Option => option !== null);
}

export async function readSlots(client: PublicClient, pool: Pool, options: Option[]): Promise<Slot[]> {
  const at = { address: pool.hook, abi: viseHookAbi, blockNumber: BigInt(pool.blockNumber) } as const;
  const frame = frameOf(pool);
  const next = await client.readContract({ ...at, functionName: 'nextSlotId' });
  const optionById = new Map(options.map((option) => [option.id, option]));

  const slots = await Promise.all(
    Array.from({ length: Number(next) - 1 }, async (_, index): Promise<Slot | null> => {
      const id = index + 1;
      const [s, preview] = await Promise.all([
        client.readContract({ ...at, functionName: 'slots', args: [BigInt(id)] }),
        client.readContract({ ...at, functionName: 'previewSlot', args: [BigInt(id)] }),
      ]);
      const [lpOwner, poolId, tickLower, tickUpper, liquidity, isLocked, withdrawn, activeOptionId, premiumEarned] = s;
      if (poolId.toLowerCase() !== pool.poolId.toLowerCase()) return null;
      const [outOfRange, optionType, collateralCurrency, collateralAmount, previewStrike] = preview;

      const status: SlotStatus = withdrawn ? 'CLOSED' : isLocked ? 'LOCKED' : outOfRange ? 'AVAILABLE' : 'IN_RANGE';
      // Solidity's integer division truncates toward zero; an odd tick spacing leaves a remainder.
      const midTick = Math.trunc((tickLower + tickUpper) / 2);
      const slot: Slot = {
        id,
        lpOwner,
        tickLower,
        tickUpper,
        liquidity: liquidity.toString(),
        status,
        optionType: null,
        collateral: null,
        strikeTick: midTick,
        strikePrice: tickToPrice(midTick, frame),
        otmPercent: null,
        notionalQuote: null,
        activeOptionId: isLocked ? Number(activeOptionId) : null,
        totalPremiumEarned: premiumEarned.toString(),
      };

      const option = isLocked ? optionById.get(Number(activeOptionId)) : undefined;
      if (status === 'AVAILABLE') {
        slot.optionType = KINDS[optionType]!;
        slot.collateral = { token: tokenOf(pool, collateralCurrency), amount: collateralAmount.toString() };
        slot.strikeTick = previewStrike;
        slot.strikePrice = tickToPrice(previewStrike, frame);
      } else if (option) {
        slot.optionType = option.optionType;
        slot.collateral = option.collateral;
      }
      if (slot.optionType && slot.collateral) {
        const amount = BigInt(slot.collateral.amount);
        slot.otmPercent = otmPercent(slot.optionType, slot.strikePrice, pool.spotPrice);
        slot.notionalQuote = (
          slot.optionType === 'PUT' ? amount : quoteValueOfBase(amount, BigInt(pool.sqrtPriceX96), pool.quoteIsCurrency1)
        ).toString();
      }
      return slot;
    }),
  );
  return slots.filter((slot): slot is Slot => slot !== null);
}

/**
 * Liquidity per tick-spacing bin around spot. The contract leaves this to the client (it would not
 * fit under the EIP-170 size limit), so `liquidityNet` is read straight from PoolManager storage
 * with `extsload` and accumulated outward from the current tick, the way a swap crosses ticks.
 */
export async function readHistogram(
  client: PublicClient,
  pool: Pool,
  slots: Slot[],
  options: Option[],
  halfBins = 60,
): Promise<HistogramBin[]> {
  const spacing = pool.key.tickSpacing;
  const origin = floorTick(pool.spotTick, spacing);
  const boundaries = Array.from({ length: 2 * halfBins + 1 }, (_, i) => origin + (i - halfBins) * spacing);

  // Pool.State lives at keccak256(poolId . 6); its `ticks` mapping is 4 slots in.
  const stateSlot = BigInt(
    keccak256(encodeAbiParameters([{ type: 'bytes32' }, { type: 'uint256' }], [pool.poolId, 6n])),
  );
  const tickInfoSlot = (tick: number) =>
    keccak256(encodeAbiParameters([{ type: 'int256' }, { type: 'uint256' }], [BigInt(tick), stateSlot + 4n]));
  const words = await client.readContract({
    address: pool.poolManager,
    abi: poolManagerAbi,
    functionName: 'extsload',
    args: [boundaries.map(tickInfoSlot)],
    blockNumber: BigInt(pool.blockNumber),
  });
  // TickInfo's first word packs liquidityGross (low 128 bits) and liquidityNet (high 128 bits, signed).
  const net = new Map(boundaries.map((tick, i) => [tick, BigInt.asIntN(128, BigInt(words[i]!) >> 128n)]));

  const index = (k: number) => k + halfBins;
  const active = new Array<bigint>(2 * halfBins + 1).fill(0n);
  const vise = new Array<bigint>(2 * halfBins + 1).fill(0n);
  const clamped = new Array<bigint>(2 * halfBins + 1).fill(0n);
  const itm = new Array<boolean>(2 * halfBins + 1).fill(false);

  let liquidity = BigInt(pool.liquidity);
  active[index(0)] = liquidity;
  for (let k = 1; k <= halfBins; k++) {
    liquidity += net.get(origin + k * spacing)!; // crossing a tick upward adds its liquidityNet
    active[index(k)] = liquidity;
  }
  liquidity = BigInt(pool.liquidity);
  for (let k = -1; k >= -halfBins; k--) {
    liquidity -= net.get(origin + (k + 1) * spacing)!; // crossing downward subtracts it
    active[index(k)] = liquidity;
  }

  const optionById = new Map(options.map((option) => [option.id, option]));
  for (const slot of slots) {
    if (slot.status === 'CLOSED') continue;
    const locked = slot.status === 'LOCKED';
    const payoff = locked ? optionById.get(slot.activeOptionId ?? 0)?.live?.buyerPayoff : undefined;
    for (let tick = slot.tickLower; tick < slot.tickUpper; tick += spacing) {
      const k = (tick - origin) / spacing;
      if (k < -halfBins || k > halfBins) continue;
      (locked ? clamped : vise)[index(k)]! += BigInt(slot.liquidity);
      if (payoff !== undefined && BigInt(payoff) > 0n) itm[index(k)] = true;
    }
  }

  const frame = frameOf(pool);
  const bins = active.map((value, i): HistogramBin => {
    const tickLower = origin + (i - halfBins) * spacing;
    const edges = [tickToPrice(tickLower, frame), tickToPrice(tickLower + spacing, frame)];
    return {
      tickLower,
      tickUpper: tickLower + spacing,
      priceLow: Math.min(...edges),
      priceHigh: Math.max(...edges),
      active: value.toString(),
      vise: vise[i]!.toString(),
      clamped: clamped[i]!.toString(),
      itm: itm[i]!,
      current: i === halfBins,
    };
  });
  // Ticks and prices run in opposite directions when the quote token is currency0.
  return pool.quoteIsCurrency1 ? bins : bins.reverse();
}

export async function readAccount(
  client: PublicClient,
  pool: Pool,
  account: Address,
  swapRouter: Address | null,
): Promise<AccountState> {
  const hook = { address: pool.hook, abi: viseHookAbi } as const;
  const erc20 = (token: Token) => ({ address: token.address, abi: erc20Abi }) as const;
  const allowance = (token: Token, spender: Address) =>
    client.readContract({ ...erc20(token), functionName: 'allowance', args: [account, spender] });
  const balance = (token: Token) => client.readContract({ ...erc20(token), functionName: 'balanceOf', args: [account] });
  const unlocked = (token: Token) =>
    client.readContract({ ...hook, functionName: 'claimableUnlocked', args: [account, token.address] });

  const [native, baseBalance, quoteBalance, baseHook, quoteHook, baseRouter, quoteRouter, premiums, baseUnlocked, quoteUnlocked] =
    await Promise.all([
      client.getBalance({ address: account }),
      balance(pool.base),
      balance(pool.quote),
      allowance(pool.base, pool.hook),
      allowance(pool.quote, pool.hook),
      swapRouter ? allowance(pool.base, swapRouter) : null,
      swapRouter ? allowance(pool.quote, swapRouter) : null,
      client.readContract({ ...hook, functionName: 'claimablePremiums', args: [account, pool.quote.address] }),
      unlocked(pool.base),
      unlocked(pool.quote),
    ]);

  return {
    address: account,
    nativeBalance: native.toString(),
    base: {
      balance: baseBalance.toString(),
      hookAllowance: baseHook.toString(),
      routerAllowance: baseRouter?.toString() ?? null,
    },
    quote: {
      balance: quoteBalance.toString(),
      hookAllowance: quoteHook.toString(),
      routerAllowance: quoteRouter?.toString() ?? null,
    },
    claimablePremiums: premiums.toString(),
    claimableUnlocked: { base: baseUnlocked.toString(), quote: quoteUnlocked.toString() },
  };
}

// --- Activity feed -----------------------------------------------------------------------------

/** Where the event scan stands. Keep one per process and pass it to every `syncActivity` call. */
export type ActivityCursor = {
  scannedTo: bigint | null;
  /** Oldest block the feed covers */
  fromBlock: bigint | null;
  /** Newest first */
  entries: Activity[];
};

export function newActivityCursor(): ActivityCursor {
  return { scannedTo: null, fromBlock: null, entries: [] };
}

const LOOKBACK_BLOCKS = 50_000n;
const MAX_LOG_REQUESTS = 16;
const MAX_ENTRIES = 200;
const blockTimes = new Map<bigint, number>();

/**
 * Pulls the hook's events since the last call into `cursor`. Providers cap `eth_getLogs` ranges
 * very differently, so the scan walks back from the newest block and narrows the range whenever
 * the provider refuses: a narrow-range RPC still gets the most recent activity.
 */
export async function syncActivity(
  client: PublicClient,
  hook: Address,
  cursor: ActivityCursor,
  latest: bigint,
  deployBlock: bigint,
): Promise<void> {
  const firstScan = cursor.scannedTo === null;
  const lookbackStart = latest > LOOKBACK_BLOCKS ? latest - LOOKBACK_BLOCKS : 0n;
  const from = firstScan ? (deployBlock > lookbackStart ? deployBlock : lookbackStart) : cursor.scannedTo! + 1n;
  if (from > latest) return;

  const found: Log[] = [];
  let top = latest;
  let step = latest - from + 1n;
  let reached = latest + 1n;
  let lastError: unknown = null;
  for (let request = 0; request < MAX_LOG_REQUESTS && top >= from; request++) {
    const start = top - step + 1n < from ? from : top - step + 1n;
    try {
      found.push(...(await client.getLogs({ address: hook, fromBlock: start, toBlock: top })));
      reached = start;
      top = start - 1n;
    } catch (error) {
      lastError = error;
      if (step <= 10n) break;
      step = step / 8n < 10n ? 10n : step / 8n;
    }
  }
  if (reached > latest) throw lastError ?? new Error('eth_getLogs failed');

  const parsed = parseEventLogs({ abi: viseHookAbi, logs: found })
    .filter((log) => log.blockNumber !== null && log.transactionHash !== null)
    .sort((a, b) => Number(b.blockNumber! - a.blockNumber!) || (b.logIndex ?? 0) - (a.logIndex ?? 0))
    .slice(0, MAX_ENTRIES);

  const missing = [...new Set(parsed.map((log) => log.blockNumber!))].filter((n) => !blockTimes.has(n));
  await Promise.all(
    missing.map(async (blockNumber) => {
      blockTimes.set(blockNumber, Number((await client.getBlock({ blockNumber })).timestamp));
    }),
  );

  const fresh = parsed.map((log): Activity => {
    const args: Activity['args'] = {};
    for (const [name, value] of Object.entries(log.args as Record<string, unknown>)) {
      args[name] = typeof value === 'bigint' ? value.toString() : (value as string | number | boolean);
    }
    return {
      id: `${log.blockNumber}-${log.logIndex}`,
      event: log.eventName,
      args,
      txHash: log.transactionHash as Hex,
      blockNumber: log.blockNumber!.toString(),
      time: blockTimes.get(log.blockNumber!)!,
    };
  });

  // Two snapshot loads can overlap (a slow RPC outlives the 3 second cache) and scan the same
  // blocks: keep each event once, and never move the cursor backwards.
  const held = new Set(cursor.entries.map((entry) => entry.id));
  cursor.entries = [...fresh.filter((entry) => !held.has(entry.id)), ...cursor.entries].slice(0, MAX_ENTRIES);
  if (cursor.scannedTo === null || latest > cursor.scannedTo) cursor.scannedTo = latest;
  if (firstScan) cursor.fromBlock = reached;
}
