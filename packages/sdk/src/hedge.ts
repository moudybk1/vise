import { encodeFunctionData, erc20Abi, formatUnits, maxUint256, namehash, zeroHash, type Address, type Hex } from 'viem';
import { normalize } from 'viem/ens';
import { viseHookAbi } from './abi.ts';
import {
  AGENT_RECORD_KEYS,
  ViseError,
  describeRevert,
  parseOwnedAccounts,
  parsePaymentPreference,
  readEnsRecords,
  toViseError,
  type Ctx,
} from './chain.ts';
import { splitPremium, tickToPrice, type OptionKind } from './math.ts';
import { frameOf, readOptions, readPool, readSlots } from './reads.ts';
import type { EnsRecords, Pool, UnsignedTx } from './types.ts';

// The four operations behind the REST API and the MCP tools. They read live chain and ENS state
// and return unsigned calldata; nothing here holds a key.

export type AgentPolicy = {
  ens: EnsRecords;
  /** ENSIP-26 `agent.maxPremiumUsd` */
  maxPremiumUsd: number | null;
  /** ENSIP-28 `accounts.owned`, filtered to the pool's chain */
  wallets: Address[];
  /** ENSIP-31 `payment.preference` */
  preference: { chainId: number; token: Address } | null;
};

export async function resolveAgent(ctx: Ctx, name: string): Promise<AgentPolicy> {
  const ens = await readEnsRecords(ctx, name, AGENT_RECORD_KEYS);
  const cap = Number(ens.records['agent.maxPremiumUsd']);
  return {
    ens,
    maxPremiumUsd: ens.records['agent.maxPremiumUsd'] && cap > 0 ? cap : null,
    wallets: parseOwnedAccounts(ens.records['accounts.owned'] ?? null)
      .filter((account) => account.chainId === ctx.config.chainId)
      .map((account) => account.address),
    preference: parsePaymentPreference(ens.records['payment.preference'] ?? null),
  };
}

function poolSummary(ctx: Ctx, pool: Pool) {
  return {
    ens: ctx.config.ensPoolName,
    resolvedFrom: ctx.deployment.source,
    chainId: pool.chainId,
    hook: pool.hook,
    poolId: pool.poolId,
    pair: `${pool.base.symbol}/${pool.quote.symbol}`,
    quoteCurrency: pool.quote,
    spotPrice: pool.spotPrice.toFixed(2),
    twapPrice: pool.twapPrice.toFixed(2),
    ewmaVolatility: pool.sigma.toFixed(4),
    minDurationSeconds: pool.minDuration,
    maxDurationSeconds: pool.maxDuration,
  };
}

/** `pair` is the pool subname's first label, e.g. `eth-usdc` for `eth-usdc.pools.vise.eth`. */
function assertPair(ctx: Ctx, pair: string | undefined) {
  const configured = ctx.config.ensPoolName?.split('.')[0];
  if (pair && configured && pair.toLowerCase() !== configured.toLowerCase()) {
    throw new ViseError('UNKNOWN_PAIR', 404, `No Vise pool is configured for "${pair}". Available: "${configured}".`);
  }
}

export type DiscoverInput = {
  pair?: string;
  direction: OptionKind;
  maxOtmPercent?: number;
  minNotionalUsd?: number;
};

/** Available out-of-range slots for one direction, closest to the money first. */
export async function discoverHedges(ctx: Ctx, input: DiscoverInput) {
  assertPair(ctx, input.pair);
  try {
    const pool = await readPool(ctx);
    const slots = await readSlots(ctx.client, pool, await readOptions(ctx.client, pool));
    const maxOtm = input.maxOtmPercent ?? 5;
    const minNotional = input.minNotionalUsd ?? 100;
    const notionalUsd = (raw: string | null) => Number(formatUnits(BigInt(raw ?? 0), pool.quote.decimals));

    const matches = slots
      .filter(
        (slot) =>
          slot.status === 'AVAILABLE' &&
          slot.optionType === input.direction &&
          slot.otmPercent! <= maxOtm &&
          notionalUsd(slot.notionalQuote) >= minNotional,
      )
      .sort((a, b) => a.otmPercent! - b.otmPercent! || notionalUsd(b.notionalQuote) - notionalUsd(a.notionalQuote));

    // An indicative premium for one hour, or the nearest tenor the pool allows.
    const duration = Math.min(Math.max(3600, pool.minDuration), pool.maxDuration);
    const premiums = await Promise.all(
      matches.map((slot) =>
        ctx.client.readContract({
          address: pool.hook,
          abi: viseHookAbi,
          functionName: 'quotePremium',
          args: [BigInt(slot.id), duration],
          blockNumber: BigInt(pool.blockNumber),
        }),
      ),
    );

    return {
      pool: poolSummary(ctx, pool),
      direction: input.direction,
      hedges: matches.map((slot, i) => ({
        slotId: slot.id,
        optionType: slot.optionType!,
        strikeTick: slot.strikeTick,
        strikePrice: slot.strikePrice.toFixed(2),
        otmPercent: Number(slot.otmPercent!.toFixed(3)),
        collateral: {
          currency: slot.collateral!.token.address,
          symbol: slot.collateral!.token.symbol,
          decimals: slot.collateral!.token.decimals,
          amount: slot.collateral!.amount,
        },
        notionalUsd: Number(notionalUsd(slot.notionalQuote).toFixed(2)),
        indicativePremium: {
          durationSeconds: duration,
          amount: premiums[i]!.toString(),
          formatted: `${formatUnits(premiums[i]!, pool.quote.decimals)} ${pool.quote.symbol}`,
        },
      })),
    };
  } catch (error) {
    throw toViseError(error);
  }
}

export type QuoteInput = {
  slotId: number;
  durationSeconds: number;
  buyerEns?: string;
  /** The wallet that will sign. Defaults to the first ENSIP-28 account on the pool's chain. */
  buyerAddress?: Address;
  /** Slippage guard for the built transaction. Defaults to the quoted premium plus 1%. */
  maxPremiumQuote?: bigint;
};

/** A live premium quote, the buyer's ENS policy check, and unsigned `buyOption` calldata. */
export async function quoteOption(ctx: Ctx, input: QuoteInput) {
  if (!Number.isInteger(input.slotId) || input.slotId < 1) {
    throw new ViseError('BAD_REQUEST', 400, 'slotId must be a positive integer.');
  }
  if (!Number.isInteger(input.durationSeconds) || input.durationSeconds < 1) {
    throw new ViseError('BAD_REQUEST', 400, 'durationSeconds must be a positive integer.');
  }
  let buyerEnsNode: Hex = zeroHash;
  if (input.buyerEns) {
    try {
      buyerEnsNode = namehash(normalize(input.buyerEns));
    } catch {
      throw new ViseError('BAD_REQUEST', 400, `"${input.buyerEns}" is not a valid ENS name.`);
    }
  }

  try {
    const pool = await readPool(ctx);
    // quotePremium does not check the pause, but buyOption would revert: say so before any approval.
    if (pool.paused) throw new ViseError('ENTRY_PAUSED', 409, describeRevert('EntryPaused')!);
    if (input.durationSeconds < pool.minDuration || input.durationSeconds > pool.maxDuration) {
      throw new ViseError(
        'INVALID_DURATION',
        422,
        `durationSeconds must be between ${pool.minDuration} and ${pool.maxDuration} for this pool.`,
      );
    }
    const at = { address: pool.hook, abi: viseHookAbi, blockNumber: BigInt(pool.blockNumber) } as const;
    const slotId = BigInt(input.slotId);
    const [premium, preview, agent] = await Promise.all([
      // quotePremium reverts with SlotNotOutOfRange / SlotAlreadyLocked / SlotNotAvailable.
      ctx.client.readContract({ ...at, functionName: 'quotePremium', args: [slotId, input.durationSeconds] }),
      ctx.client.readContract({ ...at, functionName: 'previewSlot', args: [slotId] }),
      input.buyerEns ? resolveAgent(ctx, input.buyerEns) : null,
    ]);
    const [, optionType, collateralCurrency, collateralAmount, strikeTick] = preview;
    const collateral =
      collateralCurrency.toLowerCase() === pool.base.address.toLowerCase() ? pool.base : pool.quote;
    const { lpShare, keeperBounty, protocolFee } = splitPremium(premium);

    // The quote token is treated as a dollar stablecoin: the ENSIP-26 cap is in USD.
    const premiumUsd = Number(formatUnits(premium, pool.quote.decimals));
    const withinSpendingCap =
      agent?.maxPremiumUsd === null || agent?.maxPremiumUsd === undefined ? null : premiumUsd <= agent.maxPremiumUsd;
    // ENSIP-31: pay an in-the-money Call out in the quote token unless the buyer names another asset.
    const settleInQuote = agent?.preference
      ? agent.preference.token.toLowerCase() === pool.quote.address.toLowerCase()
      : true;

    const maxPremium = input.maxPremiumQuote ?? premium + (premium + 99n) / 100n;
    const data = encodeFunctionData({
      abi: viseHookAbi,
      functionName: 'buyOption',
      args: [slotId, input.durationSeconds, buyerEnsNode, maxPremium, settleInQuote],
    });
    const from = input.buyerAddress ?? agent?.wallets[0] ?? null;

    let allowance: bigint | null = null;
    let estimatedGas: bigint | null = null;
    if (from) {
      allowance = await ctx.client.readContract({
        address: pool.quote.address,
        abi: erc20Abi,
        functionName: 'allowance',
        args: [from, pool.hook],
      });
      // Only succeeds once the buyer holds the premium and has approved the hook.
      estimatedGas = await ctx.client.estimateGas({ account: from, to: pool.hook, data }).catch(() => null);
    }

    return {
      quoteId: `qt_${pool.blockNumber}_${input.slotId}_${input.durationSeconds}`,
      slotId: input.slotId,
      durationSeconds: input.durationSeconds,
      poolEns: ctx.config.ensPoolName,
      poolId: pool.poolId,
      optionType: optionType === 0 ? ('CALL' as const) : ('PUT' as const),
      strikeTick,
      strikePriceQuote: tickToPrice(strikeTick, frameOf(pool)).toFixed(2),
      spotPriceQuote: pool.spotPrice.toFixed(2),
      ewmaVolatility: pool.sigma.toFixed(4),
      collateral: {
        currency: collateral.address,
        symbol: collateral.symbol,
        decimals: collateral.decimals,
        amount: collateralAmount.toString(),
      },
      premium: {
        currency: pool.quote.address,
        symbol: pool.quote.symbol,
        decimals: pool.quote.decimals,
        total: premium.toString(),
        lpShare94: lpShare.toString(),
        protocolFee4: protocolFee.toString(),
        keeperBounty2: keeperBounty.toString(),
      },
      ensCompliance: {
        buyerEns: input.buyerEns ?? null,
        /** namehash(buyerEns), recorded onchain with the option. Zero without a name. */
        buyerEnsNode,
        resolved: agent ? Object.values(agent.ens.records).some((value) => value !== null) : false,
        ensError: agent?.ens.error ?? null,
        ensip26MaxPremiumUsd: agent?.maxPremiumUsd?.toFixed(2) ?? null,
        withinSpendingCap,
        ensip28Wallets: agent?.wallets ?? [],
        ensip31Preference: agent?.ens.records['payment.preference'] ?? null,
        settleInQuote,
      },
      maxPremiumQuote: maxPremium.toString(),
      approval: {
        to: pool.quote.address,
        data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [pool.hook, maxPremium] }),
        value: '0',
        /** Null when the buyer's wallet is not known. */
        required: allowance === null ? null : allowance < maxPremium,
      },
      tx: { from, to: pool.hook, data, value: '0', estimatedGas: estimatedGas?.toString() ?? null },
      validUntil: pool.blockTime + 60,
    };
  } catch (error) {
    throw toViseError(error);
  }
}

export type Quote = Awaited<ReturnType<typeof quoteOption>>;

/** Throws the policy errors a purchase must not pass: the ENSIP-26 cap and ENSIP-28 wallet consent. */
export function assertPolicy(quote: Quote, signer: Address | null) {
  const { ensCompliance: ens } = quote;
  // Fail closed: a buyer that names itself is held to its records, so records that cannot be read
  // stop the purchase instead of silently skipping the cap and consent checks.
  if (ens.buyerEns && ens.ensError) {
    throw new ViseError('ENS_UNAVAILABLE', 503, `${ens.buyerEns}'s policy records could not be read (${ens.ensError}). Try again shortly.`);
  }
  if (ens.withinSpendingCap === false) {
    throw new ViseError(
      'EXCEEDS_ENSIP26_CAP',
      422,
      `The premium is above ${ens.buyerEns}'s agent.maxPremiumUsd of ${ens.ensip26MaxPremiumUsd}.`,
    );
  }
  if (signer && ens.ensip28Wallets.length > 0) {
    const listed = ens.ensip28Wallets.some((wallet) => wallet.toLowerCase() === signer.toLowerCase());
    if (!listed) {
      throw new ViseError(
        'ENSIP28_WALLET_NOT_LISTED',
        422,
        `${signer} is not in ${ens.buyerEns}'s accounts.owned record for this chain.`,
      );
    }
  }
}

export type BuildBuyInput = {
  slotId: number;
  durationSeconds: number;
  maxPremiumQuote: string;
  buyerEns: string;
  buyerAddress?: Address;
};

/** Policy-checked, slippage-guarded calldata for `buyOption`, with the approval it needs. */
export async function buildBuyTx(ctx: Ctx, input: BuildBuyInput) {
  if (!/^\d+$/.test(input.maxPremiumQuote) || BigInt(input.maxPremiumQuote) > maxUint256) {
    throw new ViseError('BAD_REQUEST', 400, 'maxPremiumQuote must be a whole number in the quote token\'s smallest unit.');
  }
  const maxPremiumQuote = BigInt(input.maxPremiumQuote);
  const quote = await quoteOption(ctx, { ...input, maxPremiumQuote });
  if (BigInt(quote.premium.total) > maxPremiumQuote) {
    throw new ViseError(
      'PREMIUM_EXCEEDS_MAX',
      422,
      `The premium is ${quote.premium.total}, above maxPremiumQuote ${input.maxPremiumQuote}.`,
    );
  }
  assertPolicy(quote, input.buyerAddress ?? null);
  return {
    slotId: quote.slotId,
    durationSeconds: quote.durationSeconds,
    premium: quote.premium,
    maxPremiumQuote: quote.maxPremiumQuote,
    ensCompliance: quote.ensCompliance,
    steps: [
      { step: 'approve', description: `Approve the hook to pull up to ${input.maxPremiumQuote} of ${quote.premium.symbol}`, ...quote.approval },
      { step: 'buyOption', description: 'Buy the option; reverts if the premium is above maxPremiumQuote', ...quote.tx },
    ],
    validUntil: quote.validUntil,
  };
}

/** Where an option stands: expiry, TWAP against strike, the payoff if settled now, and the settle call. */
export async function checkSettlement(ctx: Ctx, input: { optionId: number }) {
  try {
    const pool = await readPool(ctx);
    const option = (await readOptions(ctx.client, pool)).find((candidate) => candidate.id === input.optionId);
    if (!option) throw new ViseError('OPTION_NOT_FOUND', 404, `Option ${input.optionId} does not exist in this pool.`);

    const settleTx: UnsignedTx = {
      to: pool.hook,
      data: encodeFunctionData({ abi: viseHookAbi, functionName: 'settleOption', args: [BigInt(option.id)] }),
      value: '0',
    };
    const live = option.live;
    return {
      optionId: option.id,
      slotId: option.slotId,
      status: option.status,
      optionType: option.optionType,
      buyer: option.buyer,
      strikeTick: option.strikeTick,
      strikePrice: option.strikePrice.toFixed(2),
      spotPrice: pool.spotPrice.toFixed(2),
      twapTick: live?.twapTick ?? pool.twapTick,
      twapPrice: (live?.twapPrice ?? pool.twapPrice).toFixed(2),
      twapWindowSeconds: pool.twapWindow,
      expiry: option.expiry,
      secondsToExpiry: Math.max(0, option.expiry - pool.blockTime),
      expired: live?.expired ?? true,
      /** Anyone may call settleOption once this is true; the caller earns the keeper bounty. */
      readyToSettle: live?.expired ?? false,
      inTheMoney: live ? BigInt(live.buyerPayoff) > 0n : option.status === 'SETTLED_ITM',
      collateral: {
        currency: option.collateral.token.address,
        symbol: option.collateral.token.symbol,
        decimals: option.collateral.token.decimals,
        amount: option.collateral.amount,
      },
      /** Buyer payoff in the collateral token if settled at this block. Null once settled. */
      unrealizedPayoff: live?.buyerPayoff ?? null,
      lpReturn: live?.lpReturn ?? null,
      settleInQuote: option.settleInQuote,
      keeperBounty: { amount: option.keeperBounty, symbol: pool.quote.symbol, decimals: pool.quote.decimals },
      settleTx: option.status === 'ACTIVE' ? settleTx : null,
    };
  } catch (error) {
    throw toViseError(error);
  }
}
