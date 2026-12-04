import { ViseError, resolveAgent } from '@vise-protocol/sdk';
import { namehash } from 'viem';
import { normalize } from 'viem/ens';
import { getCtx, getSnapshot, route } from '@/lib/server';

export const dynamic = 'force-dynamic';

/**
 * GET /api/v1/agents/:ensName/positions: resolves the name live and returns its ENSIP-26 limit,
 * ENSIP-28 wallets, ENSIP-31 preference, and the options bought under it.
 */
export const GET = route(async (_request, { ensName }) => {
  // Next has already decoded the segment: decoding again breaks on a literal "%".
  const name = ensName ?? '';
  let node: string;
  try {
    node = namehash(normalize(name));
  } catch {
    throw new ViseError('BAD_REQUEST', 400, `"${name}" is not a valid ENS name.`);
  }
  const [policy, snapshot] = await Promise.all([resolveAgent(await getCtx(), name), getSnapshot()]);
  const wallets = new Set(policy.wallets.map((wallet) => wallet.toLowerCase()));
  const options = snapshot.options.filter(
    (option) => option.buyerEnsNode.toLowerCase() === node || wallets.has(option.buyer.toLowerCase()),
  );
  // Settlement amounts only exist in events; they are attached when the event is inside the scanned window.
  const settlements = new Map(
    snapshot.activity.filter((entry) => entry.event === 'OptionSettled').map((entry) => [entry.args.optionId, entry]),
  );
  const withSettlement = options.map((option) => {
    const event = settlements.get(String(option.id));
    return {
      ...option,
      settlement: event
        ? { buyerPayoff: event.args.buyerPayoff, lpReturn: event.args.lpReturn, twapTick: event.args.settlementTwapTick, txHash: event.txHash }
        : null,
    };
  });
  return {
    ens: policy.ens,
    ensip26MaxPremiumUsd: policy.maxPremiumUsd,
    ensip28Wallets: policy.wallets,
    ensip31Preference: policy.ens.records['payment.preference'] ?? null,
    active: withSettlement.filter((option) => option.status === 'ACTIVE'),
    settled: withSettlement.filter((option) => option.status !== 'ACTIVE'),
    premiumsPaid: {
      amount: options.reduce((sum, option) => sum + BigInt(option.premiumPaid), 0n).toString(),
      symbol: snapshot.pool.quote.symbol,
      decimals: snapshot.pool.quote.decimals,
    },
    blockNumber: snapshot.pool.blockNumber,
  };
});
