import { createWalletClient, erc20Abi, formatUnits, http, parseEventLogs, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { viseHookAbi } from './abi.ts';
import { ViseError, chainFor, toViseError, type Ctx } from './chain.ts';
import { assertPolicy, discoverHedges, quoteOption } from './hedge.ts';
import type { OptionKind } from './math.ts';
import { readOptions, readPool } from './reads.ts';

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

/** Settles every expired option. Permissionless: the signer earns each option's keeper bounty. */
export async function settleExpired(ctx: Ctx, privateKey: Hex): Promise<SettleResult[]> {
  const { account, wallet } = walletFor(ctx, privateKey);
  const pool = await readPool(ctx);
  const due = (await readOptions(ctx.client, pool)).filter((option) => option.live?.expired);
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
