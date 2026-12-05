import { encodeFunctionData, erc20Abi, maxUint256, type Address } from 'viem';
import { mintAbi, swapRouterAbi } from './abi.ts';
import { ViseError } from './chain.ts';
import { priceToTick, sqrtPriceX96AtTick, swapInputForMove } from './math.ts';
import { frameOf } from './reads.ts';
import type { OptionKind } from './math.ts';
import type { AccountState, HistogramBin, Pool, Slot, Token, UnsignedTx } from './types.ts';

// Testnet demo helpers. They build unsigned transactions against the mock tokens' open faucet and
// v4-core's PoolSwapTest router; the connected wallet signs them.

export type DemoTx = UnsignedTx & { label: string };

export function buildMintTx(token: Token, to: Address, amount: bigint): DemoTx {
  return {
    label: `Mint ${token.symbol}`,
    to: token.address,
    data: encodeFunctionData({ abi: mintAbi, functionName: 'mint', args: [to, amount] }),
    value: '0',
  };
}

/** Sides with no open slot within `maxOtmPercent` of spot: where the agent's discovery comes back empty. */
export function sidesWithoutSlot(slots: Slot[], maxOtmPercent = 5): OptionKind[] {
  return (['CALL', 'PUT'] as const).filter(
    (kind) =>
      !slots.some(
        (slot) => slot.status === 'AVAILABLE' && slot.optionType === kind && slot.otmPercent !== null && slot.otmPercent <= maxOtmPercent,
      ),
  );
}

export type Shock = {
  targetPrice: number;
  targetTick: number;
  /** The token the swap sells */
  input: Token;
  /** Upper estimate of what the swap consumes, in the input token */
  estimatedInput: string;
  txs: DemoTx[];
};

/**
 * A swap that pushes spot by `percent` (positive is up), stopping at the target price.
 * `account` trims the list: tokens are minted and the router approved only when needed.
 */
export function buildShock(
  pool: Pool,
  bins: HistogramBin[],
  swapRouter: Address,
  percent: number,
  account: AccountState,
): Shock {
  if (!(Math.abs(percent) >= 0.1 && Math.abs(percent) <= 30)) {
    throw new ViseError('BAD_REQUEST', 400, 'The shock must move spot by between 0.1% and 30%.');
  }
  const frame = frameOf(pool);
  const targetPrice = pool.spotPrice * (1 + percent / 100);
  const targetTick = priceToTick(targetPrice, frame);
  const current = BigInt(pool.sqrtPriceX96);
  const limit = sqrtPriceX96AtTick(targetTick);
  const zeroForOne = limit < current;
  const inputIsBase = zeroForOne === pool.quoteIsCurrency1;
  const input = inputIsBase ? pool.base : pool.quote;

  // Size the swap against the deepest bin on the way, with 50% headroom plus the pool fee.
  // The price limit stops the swap at the target, and the router only pulls what was used.
  const [low, high] = [Math.min(pool.spotPrice, targetPrice), Math.max(pool.spotPrice, targetPrice)];
  let deepest = BigInt(pool.liquidity);
  for (const bin of bins) {
    if (bin.priceHigh >= low && bin.priceLow <= high && BigInt(bin.active) > deepest) deepest = BigInt(bin.active);
  }
  const estimatedInput = (swapInputForMove(deepest, current, limit) * 3n) / 2n + 1n;

  const held = inputIsBase ? account.base : account.quote;
  const txs: DemoTx[] = [];
  if (BigInt(held.balance) < estimatedInput) {
    txs.push(buildMintTx(input, account.address, estimatedInput - BigInt(held.balance)));
  }
  if (BigInt(held.routerAllowance ?? 0) < estimatedInput) {
    txs.push({
      label: `Approve ${input.symbol} for the swap router`,
      to: input.address,
      data: encodeFunctionData({ abi: erc20Abi, functionName: 'approve', args: [swapRouter, maxUint256] }),
      value: '0',
    });
  }
  txs.push({
    label: `Swap ${input.symbol} to move spot to ${targetPrice.toFixed(2)}`,
    to: swapRouter,
    data: encodeFunctionData({
      abi: swapRouterAbi,
      functionName: 'swap',
      args: [
        pool.key,
        { zeroForOne, amountSpecified: -estimatedInput, sqrtPriceLimitX96: limit },
        { takeClaims: false, settleUsingBurn: false },
        '0x',
      ],
    }),
    value: '0',
  });
  return { targetPrice, targetTick, input, estimatedInput: estimatedInput.toString(), txs };
}
