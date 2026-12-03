import type { Address, Hex } from 'viem';
import type { OptionKind } from './math.ts';

// Everything here is JSON-safe: raw token amounts are decimal strings in the token's smallest unit.

export type Token = { address: Address; symbol: string; decimals: number };
export type Amount = { token: Token; amount: string };

export type PoolKey = { currency0: Address; currency1: Address; fee: number; tickSpacing: number; hooks: Address };

export type Pool = {
  chainId: number;
  hook: Address;
  poolManager: Address;
  poolId: Hex;
  key: PoolKey;
  base: Token;
  quote: Token;
  quoteIsCurrency1: boolean;
  /** Seconds */
  twapWindow: number;
  minDuration: number;
  maxDuration: number;
  /** Annualized volatility floor, 0.4 = 40% */
  minSigma: number;
  minPremium: string;
  minSlotNotional: string;
  /** New deposits and purchases are paused by the guardian. Exits are never paused. */
  paused: boolean;
  sqrtPriceX96: string;
  spotTick: number;
  twapTick: number;
  /** Quote per base, human units */
  spotPrice: number;
  twapPrice: number;
  /** Active in-range liquidity */
  liquidity: string;
  /** Annualized volatility used for pricing: max(EWMA, floor) */
  sigma: number;
  blockNumber: string;
  /** Unix seconds of `blockNumber` */
  blockTime: number;
};

/** AVAILABLE: on the curve and out of range. IN_RANGE: on the curve, spot is inside it. LOCKED: an option holds it. CLOSED: withdrawn or settled into claims. */
export type SlotStatus = 'AVAILABLE' | 'IN_RANGE' | 'LOCKED' | 'CLOSED';

export type Slot = {
  id: number;
  lpOwner: Address;
  tickLower: number;
  tickUpper: number;
  liquidity: string;
  status: SlotStatus;
  /** What the slot underwrites now (AVAILABLE) or underwrote when it was locked (LOCKED). */
  optionType: OptionKind | null;
  collateral: Amount | null;
  strikeTick: number;
  strikePrice: number;
  /** Distance from spot to strike in percent; positive is out of the money. */
  otmPercent: number | null;
  /** Collateral valued in quote at spot */
  notionalQuote: string | null;
  activeOptionId: number | null;
  /** The LP's 94% share of every premium this slot has earned, in quote */
  totalPremiumEarned: string;
};

export type OptionStatus = 'ACTIVE' | 'SETTLED_ITM' | 'SETTLED_OTM';

export type Option = {
  id: number;
  slotId: number;
  buyer: Address;
  buyerEnsNode: Hex;
  optionType: OptionKind;
  strikeTick: number;
  strikePrice: number;
  collateral: Amount;
  premiumPaid: string;
  keeperBounty: string;
  /** Unix seconds */
  createdAt: number;
  expiry: number;
  settleInQuote: boolean;
  status: OptionStatus;
  /** Outcome if settled at this block. Null once settled. */
  live: { twapTick: number; twapPrice: number; buyerPayoff: string; lpReturn: string; expired: boolean } | null;
};

/** One tick-spacing-wide bin. Bins are ordered by ascending price. */
export type HistogramBin = {
  tickLower: number;
  tickUpper: number;
  priceLow: number;
  priceHigh: number;
  /** Liquidity on the curve in this bin, Vise slots included */
  active: string;
  /** Part of `active` that belongs to Vise slots */
  vise: string;
  /** Liquidity an option has removed from the curve and holds as ERC-6909 claims */
  clamped: string;
  /** The clamped liquidity here backs an option that is in the money at the current TWAP */
  itm: boolean;
  /** Spot is in this bin */
  current: boolean;
};

export type Activity = {
  /** `${blockNumber}-${logIndex}` */
  id: string;
  event: string;
  args: Record<string, string | number | boolean>;
  txHash: Hex;
  blockNumber: string;
  /** Unix seconds */
  time: number;
};

export type AccountState = {
  address: Address;
  nativeBalance: string;
  base: { balance: string; hookAllowance: string; routerAllowance: string | null };
  quote: { balance: string; hookAllowance: string; routerAllowance: string | null };
  /** Earned premiums waiting in the hook, in quote */
  claimablePremiums: string;
  /** Released collateral and swap fees waiting as ERC-6909 claims */
  claimableUnlocked: { base: string; quote: string };
};

export type EnsRecords = {
  name: string;
  chainId: number;
  records: Record<string, string | null>;
  /** Why records could not be read, if they could not */
  error: string | null;
};

export type UnsignedTx = { to: Address; data: Hex; value: string };
