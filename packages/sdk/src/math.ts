// Pure price and tick arithmetic. Floats are used for display and for choosing ticks; every amount
// that moves onchain is computed by the contracts, never here.

export type PriceFrame = { quoteIsCurrency1: boolean; baseDecimals: number; quoteDecimals: number };
export type OptionKind = 'CALL' | 'PUT';

const LOG_TICK = Math.log(1.0001);
const Q96 = 2n ** 96n;

/** Price of one base token in quote tokens, in human units, at `tick`. */
export function tickToPrice(tick: number, frame: PriceFrame): number {
  const currency1Per0 = Math.exp(tick * LOG_TICK);
  const quotePerBaseRaw = frame.quoteIsCurrency1 ? currency1Per0 : 1 / currency1Per0;
  return quotePerBaseRaw * 10 ** (frame.baseDecimals - frame.quoteDecimals);
}

/** The tick closest to `price` (quote per base, human units). */
export function priceToTick(price: number, frame: PriceFrame): number {
  const quotePerBaseRaw = price / 10 ** (frame.baseDecimals - frame.quoteDecimals);
  const tick = Math.log(quotePerBaseRaw) / LOG_TICK;
  return Math.round(frame.quoteIsCurrency1 ? tick : -tick);
}

export function sqrtPriceX96ToPrice(sqrtPriceX96: bigint, frame: PriceFrame): number {
  const root = Number(sqrtPriceX96) / Number(Q96);
  const currency1Per0 = root * root;
  const quotePerBaseRaw = frame.quoteIsCurrency1 ? currency1Per0 : 1 / currency1Per0;
  return quotePerBaseRaw * 10 ** (frame.baseDecimals - frame.quoteDecimals);
}

/** sqrt(1.0001^tick) * 2^96, to double precision. Good for a swap price limit, not for accounting. */
export function sqrtPriceX96AtTick(tick: number): bigint {
  return BigInt(Math.floor(Math.exp((tick * LOG_TICK) / 2) * Number(Q96)));
}

/** Largest multiple of `spacing` that is <= `tick`. */
export function floorTick(tick: number, spacing: number): number {
  return Math.floor(tick / spacing) * spacing;
}

/** How far the strike is from spot, in percent. Positive is out of the money. */
export function otmPercent(kind: OptionKind, strikePrice: number, spotPrice: number): number {
  const distance = ((strikePrice - spotPrice) / spotPrice) * 100;
  return kind === 'CALL' ? distance : -distance;
}

/** Mirrors VisePricing.split: 94% LP, 2% keeper, the protocol takes the remainder (4%). */
export function splitPremium(premium: bigint): { lpShare: bigint; keeperBounty: bigint; protocolFee: bigint } {
  const lpShare = (premium * 9400n) / 10000n;
  const keeperBounty = (premium * 200n) / 10000n;
  return { lpShare, keeperBounty, protocolFee: premium - lpShare - keeperBounty };
}

export type SlotRange = {
  tickLower: number;
  tickUpper: number;
  strikeTick: number;
  strikePrice: number;
  /** What the slot would underwrite, or null when the range touches the current tick. */
  kind: OptionKind | null;
};

/**
 * The two-spacing-wide range centred on the tick nearest to `strikePrice`, and what it underwrites
 * at `spotTick`. Mirrors ViseHook._side: below its lower tick a position is all currency0, at or
 * above its upper tick it is all currency1.
 */
export function slotRangeForStrike(
  strikePrice: number,
  spotTick: number,
  tickSpacing: number,
  frame: PriceFrame,
): SlotRange {
  const strikeTick = Math.round(priceToTick(strikePrice, frame) / tickSpacing) * tickSpacing;
  const tickLower = strikeTick - tickSpacing;
  const tickUpper = strikeTick + tickSpacing;
  const holdsCurrency0 = spotTick < tickLower;
  const holdsCurrency1 = spotTick >= tickUpper;
  let kind: OptionKind | null = null;
  if (holdsCurrency0 || holdsCurrency1) {
    const holdsQuote = holdsCurrency0 !== frame.quoteIsCurrency1;
    kind = holdsQuote ? 'PUT' : 'CALL';
  }
  return { tickLower, tickUpper, strikeTick, strikePrice: tickToPrice(strikeTick, frame), kind };
}

/**
 * Input needed to move a constant-liquidity pool from one sqrt price to another, before fees.
 * Token0 in when the price falls, token1 in when it rises.
 */
export function swapInputForMove(liquidity: bigint, fromSqrtX96: bigint, toSqrtX96: bigint): bigint {
  if (toSqrtX96 < fromSqrtX96) return (liquidity * Q96 * (fromSqrtX96 - toSqrtX96)) / (fromSqrtX96 * toSqrtX96);
  return (liquidity * (toSqrtX96 - fromSqrtX96)) / Q96;
}
