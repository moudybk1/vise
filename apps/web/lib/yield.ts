import { splitPremium, type Option, type Pool, type Slot } from '@vise-protocol/sdk';

/** Premium an option paid as a share of the collateral it locked, valued in quote at the strike. */
export function premiumRate(pool: Pool, option: Option): number {
  const collateral = Number(option.collateral.amount) / 10 ** option.collateral.token.decimals;
  const notional = option.optionType === 'CALL' ? collateral * option.strikePrice : collateral;
  const premium = Number(option.premiumPaid) / 10 ** pool.quote.decimals;
  return notional > 0 ? premium / notional : 0;
}

/** Live premiums earned by Vise LPs: totals and one row per option sold. No annualization. */
export function lpYield(pool: Pool, slots: Slot[], options: Option[]) {
  const earned = slots.reduce((sum, slot) => sum + BigInt(slot.totalPremiumEarned), 0n);
  return {
    /** The LPs' 94% share of every premium paid, in the quote token's smallest unit */
    premiumsEarned: earned.toString(),
    optionsSold: options.length,
    options: options.map((option) => ({
      optionId: option.id,
      slotId: option.slotId,
      optionType: option.optionType,
      durationSeconds: option.expiry - option.createdAt,
      premiumPaid: option.premiumPaid,
      lpShare: splitPremium(BigInt(option.premiumPaid)).lpShare.toString(),
      /** premium / collateral notional at the strike, in percent, for the option's own tenor */
      premiumOverNotionalPercent: Number((premiumRate(pool, option) * 100).toFixed(4)),
      status: option.status,
    })),
  };
}
