import { createWalletClient, erc20Abi, formatUnits, http, maxUint256, parseEventLogs, parseUnits, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { mintAbi, viseHookAbi } from './abi.ts';
import { ViseError, chainFor, toViseError, type Ctx } from './chain.ts';
import { sidesWithoutSlot } from './demo.ts';
import { assertPolicy, discoverHedges, quoteOption } from './hedge.ts';
import { slotRangeForStrike, type OptionKind } from './math.ts';
import { frameOf, quoteValueOfBase, readOptions, readPool, readSlots } from './reads.ts';

// The signing side: the autonomous hedger and the settlement keeper. Both take a private key and
// are only ever imported by server-side code.

function walletFor(ctx: Ctx, privateKey: Hex) {
  const account = privateKeyToAccount(privateKey);
  const wallet = createWalletClient({
    account,
    chain: chainFor(ctx.config.chainId),
    transport: http(ctx.config.rpcUrls[0]),
  });
  return { account, wallet };
}

export function addressOfKey(privateKey: Hex): Address {
  return privateKeyToAccount(privateKey).address;
}

export type HedgeStep = { step: string; detail: string; txHash?: Hex };
export type HedgeResult = {
  agent: Address;
  optionId: number | null;
  slotId: number | null;
  premium: string | null;
  steps: HedgeStep[];
};

export type HedgeInput = {
  direction: OptionKind;
  durationSeconds: number;
  maxOtmPercent?: number;
  minNotionalUsd?: number;
  /** Called after every step, so a caller can stream progress. */
  onStep?: (step: HedgeStep) => void;
};

/**
 * One full hedge: resolve the agent's ENS policy, discover a slot, quote it onchain, check the
 * ENSIP-26 cap and ENSIP-28 wallet consent, then approve and buy.
 */
export async function executeHedge(ctx: Ctx, privateKey: Hex, input: HedgeInput): Promise<HedgeResult> {
  const { account, wallet } = walletFor(ctx, privateKey);
  const result: HedgeResult = { agent: account.address, optionId: null, slotId: null, premium: null, steps: [] };
  const note = (step: string, detail: string, txHash?: Hex) => {
    const entry = txHash ? { step, detail, txHash } : { step, detail };
    result.steps.push(entry);
    input.onStep?.(entry);
  };
  const buyerEns = ctx.config.ensAgentName ?? undefined;

  try {
    const found = await discoverHedges(ctx, input);
    note(
      'discover',
      `${found.pool.ens ?? found.pool.hook} resolved from ${found.pool.resolvedFrom === 'ens' ? 'ENS' : 'environment'}: spot ${found.pool.spotPrice}, volatility ${(Number(found.pool.ewmaVolatility) * 100).toFixed(1)}%. ${found.hedges.length} ${input.direction} slot(s) available.`,
    );
    const target = found.hedges[0];
    if (!target) {
      throw new ViseError('NO_HEDGE_AVAILABLE', 404, `No available ${input.direction} slot matches the agent's limits.`);
    }

    const quote = await quoteOption(ctx, {
      slotId: target.slotId,
      durationSeconds: input.durationSeconds,
      buyerAddress: account.address,
      ...(buyerEns ? { buyerEns } : {}),
    });
    const premium = BigInt(quote.premium.total);
    const premiumText = `${formatUnits(premium, quote.premium.decimals)} ${quote.premium.symbol}`;
    result.slotId = target.slotId;
    result.premium = quote.premium.total;
    note('quote', `Slot ${target.slotId}: ${quote.optionType} at strike ${quote.strikePriceQuote}, ${input.durationSeconds}s, premium ${premiumText}.`);

    // Policy: the ENS records when the name has them, otherwise the local cap.
    const ens = quote.ensCompliance;
    assertPolicy(quote, account.address);
    if (ens.withinSpendingCap === null) {
      const cap = ctx.config.agentMaxPremiumUsd;
      if (Number(formatUnits(premium, quote.premium.decimals)) > cap) {
        throw new ViseError('EXCEEDS_LOCAL_CAP', 422, `The premium ${premiumText} is above AGENT_MAX_PREMIUM_USD (${cap}).`);
      }
      const why = buyerEns
        ? `${buyerEns} has no agent.maxPremiumUsd record${ens.ensError ? ` (${ens.ensError})` : ''}.`
        : 'No ENS agent name is configured.';
      note('policy', `${why} Using the local cap of ${cap} USD: within cap.`);
    } else {
      note(
        'policy',
        `${buyerEns}: agent.maxPremiumUsd ${ens.ensip26MaxPremiumUsd} — within cap. ${ens.ensip28Wallets.length > 0 ? 'Wallet is listed in accounts.owned.' : 'No accounts.owned record.'} Payout in ${ens.settleInQuote ? quote.premium.symbol : quote.collateral.symbol}.`,
      );
    }

    const balance = await ctx.client.readContract({
      address: quote.premium.currency,
      abi: erc20Abi,
      functionName: 'balanceOf',
      args: [account.address],
    });
    if (balance < premium) {
      throw new ViseError(
        'INSUFFICIENT_BALANCE',
        422,
        `The agent wallet ${account.address} holds ${formatUnits(balance, quote.premium.decimals)} ${quote.premium.symbol}; the premium is ${premiumText}.`,
      );
    }

    const maxPremium = BigInt(quote.maxPremiumQuote);
    if (quote.approval.required) {
      const hash = await wallet.writeContract({
        address: quote.premium.currency,
        abi: erc20Abi,
        functionName: 'approve',
        args: [quote.tx.to, maxPremium],
      });
      await ctx.client.waitForTransactionReceipt({ hash });
      note('approve', `Approved the hook for up to ${formatUnits(maxPremium, quote.premium.decimals)} ${quote.premium.symbol}.`, hash);
    }

    const { request } = await ctx.client.simulateContract({
      account,
      address: quote.tx.to,
      abi: viseHookAbi,
      functionName: 'buyOption',
      args: [BigInt(target.slotId), input.durationSeconds, ens.buyerEnsNode, maxPremium, ens.settleInQuote],
    });
    const hash = await wallet.writeContract(request);
    const receipt = await ctx.client.waitForTransactionReceipt({ hash });
    const purchased = parseEventLogs({ abi: viseHookAbi, logs: receipt.logs, eventName: 'OptionPurchased' })[0];
    result.optionId = purchased ? Number(purchased.args.optionId) : null;
    note('buy', `Bought option ${result.optionId ?? ''} for ${premiumText}. Collateral is clamped as ERC-6909 claims until expiry.`, hash);
    return result;
  } catch (error) {
    throw toViseError(error);
  }
}

export type SettleResult = { optionId: number; txHash: Hex; status: 'SETTLED_ITM' | 'SETTLED_OTM' | null };

/**
 * Settles every option at least `graceSeconds` past expiry. Permissionless: the signer earns each
 * option's keeper bounty.
 */
export async function settleExpired(ctx: Ctx, privateKey: Hex, graceSeconds = 0): Promise<SettleResult[]> {
  const { account, wallet } = walletFor(ctx, privateKey);
  const pool = await readPool(ctx);
  const due = (await readOptions(ctx.client, pool)).filter(
    (option) => option.live?.expired && pool.blockTime >= option.expiry + graceSeconds,
  );
  const settled: SettleResult[] = [];
  for (const option of due) {
    try {
      const { request } = await ctx.client.simulateContract({
        account,
        address: pool.hook,
        abi: viseHookAbi,
        functionName: 'settleOption',
        args: [BigInt(option.id)],
      });
      const txHash = await wallet.writeContract(request);
      const receipt = await ctx.client.waitForTransactionReceipt({ hash: txHash });
      const event = parseEventLogs({ abi: viseHookAbi, logs: receipt.logs, eventName: 'OptionSettled' })[0];
      settled.push({
        optionId: option.id,
        txHash,
        status: event ? (event.args.status === 2 ? 'SETTLED_ITM' : 'SETTLED_OTM') : null,
      });
    } catch (error) {
      // Another keeper got there first, or the RPC failed: the next poll picks up whatever is left.
      const { code, message } = toViseError(error);
      if (code !== 'OPTION_NOT_ACTIVE') console.error(`settleOption(${option.id}) failed: ${message}`);
    }
  }
  return settled;
}

export type TopUpResult = { kind: OptionKind; slotId: number | null; txHash: Hex };

/**
 * Testnet upkeep: on each side with no open slot within the agent's reach, deposits one 1% out
 * of the money from the signer's own wallet, minting the mock tokens it needs. Shocks move spot
 * and in-the-money settlements close slots; this keeps the demo buyable. Same size as the seed
 * script's slots: 2 of the base token, or its value in quote.
 */
export async function topUpSlots(ctx: Ctx, privateKey: Hex): Promise<TopUpResult[]> {
  const { account, wallet } = walletFor(ctx, privateKey);
  const pool = await readPool(ctx);
  const slots = await readSlots(ctx.client, pool, await readOptions(ctx.client, pool));
  const created: TopUpResult[] = [];
  for (const kind of sidesWithoutSlot(slots)) {
    const range = slotRangeForStrike(pool.spotPrice * (kind === 'CALL' ? 1.01 : 0.99), pool.spotTick, pool.key.tickSpacing, frameOf(pool));
    if (range.kind !== kind) continue;
    const token = kind === 'CALL' ? pool.base : pool.quote;
    const base = parseUnits('2', pool.base.decimals);
    const amount = kind === 'CALL' ? base : quoteValueOfBase(base, BigInt(pool.sqrtPriceX96), pool.quoteIsCurrency1);

    const mined = async (hash: Hex) => void (await ctx.client.waitForTransactionReceipt({ hash }));
    const [balance, allowance] = await Promise.all([
      ctx.client.readContract({ address: token.address, abi: erc20Abi, functionName: 'balanceOf', args: [account.address] }),
      ctx.client.readContract({ address: token.address, abi: erc20Abi, functionName: 'allowance', args: [account.address, pool.hook] }),
    ]);
    if (balance < amount) {
      await mined(await wallet.writeContract({ address: token.address, abi: mintAbi, functionName: 'mint', args: [account.address, amount - balance] }));
    }
    if (allowance < amount) {
      await mined(await wallet.writeContract({ address: token.address, abi: erc20Abi, functionName: 'approve', args: [pool.hook, maxUint256] }));
    }

    const { request } = await ctx.client.simulateContract({
      account,
      address: pool.hook,
      abi: viseHookAbi,
      functionName: 'depositOORLiquidity',
      args: [pool.key, range.tickLower, range.tickUpper, amount],
    });
    const txHash = await wallet.writeContract(request);
    const receipt = await ctx.client.waitForTransactionReceipt({ hash: txHash });
    const event = parseEventLogs({ abi: viseHookAbi, logs: receipt.logs, eventName: 'SlotCreated' })[0];
    created.push({ kind, slotId: event ? Number(event.args.slotId) : null, txHash });
  }
  return created;
}
