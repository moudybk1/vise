import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  otmPercent,
  priceToTick,
  slotRangeForStrike,
  splitPremium,
  sqrtPriceX96AtTick,
  sqrtPriceX96ToPrice,
  swapInputForMove,
  tickToPrice,
} from '../src/math.ts';

const quote1 = { quoteIsCurrency1: true, baseDecimals: 18, quoteDecimals: 6 };
const quote0 = { quoteIsCurrency1: false, baseDecimals: 18, quoteDecimals: 6 };

test('ticks map to ~3,000 mUSDC per mWETH in both token orderings', () => {
  assert.ok(Math.abs(tickToPrice(-196_260, quote1) - 2999.4) < 1);
  assert.ok(Math.abs(tickToPrice(196_260, quote0) - 2999.4) < 1);
  assert.equal(priceToTick(tickToPrice(-196_260, quote1), quote1), -196_260);
  assert.equal(priceToTick(tickToPrice(196_260, quote0), quote0), 196_260);
  // A higher price is a higher tick when the quote is currency1, a lower tick otherwise.
  assert.ok(priceToTick(3100, quote1) > priceToTick(3000, quote1));
  assert.ok(priceToTick(3100, quote0) < priceToTick(3000, quote0));
});

test('sqrtPriceX96 agrees with TickMath at a known tick', () => {
  // TickMath.getSqrtPriceAtTick(-196260), read from the pool in the local deployment.
  const onchain = 4338712821394260318376764n;
  const approx = sqrtPriceX96AtTick(-196_260);
  const error = Number(approx > onchain ? approx - onchain : onchain - approx) / Number(onchain);
  assert.ok(error < 1e-9, `relative error ${error}`);
  assert.ok(Math.abs(sqrtPriceX96ToPrice(onchain, quote1) - tickToPrice(-196_260, quote1)) < 1e-6);
});

test('premium split is 94 / 4 / 2 and conserves every unit', () => {
  for (const premium of [1_000_000n, 24_500_000n, 37_588_307n, 1n, 99n]) {
    const { lpShare, keeperBounty, protocolFee } = splitPremium(premium);
    assert.equal(lpShare + keeperBounty + protocolFee, premium);
    assert.equal(lpShare, (premium * 94n) / 100n);
    assert.equal(keeperBounty, (premium * 2n) / 100n);
  }
});

test('a range above spot is a Call and one below is a Put, in both orderings', () => {
  for (const [frame, spotTick] of [[quote1, -196_260], [quote0, 196_260]] as const) {
    const call = slotRangeForStrike(3100, spotTick, 10, frame);
    const put = slotRangeForStrike(2900, spotTick, 10, frame);
    const atSpot = slotRangeForStrike(tickToPrice(spotTick, frame), spotTick, 10, frame);
    assert.equal(call.kind, 'CALL');
    assert.equal(put.kind, 'PUT');
    assert.equal(atSpot.kind, null);
    assert.equal(call.tickUpper - call.tickLower, 20);
    assert.ok(call.tickLower % 10 === 0);
    assert.ok(Math.abs(call.strikePrice - 3100) < 2);
    assert.ok(otmPercent('CALL', call.strikePrice, 3000) > 3);
    assert.ok(otmPercent('PUT', put.strikePrice, 3000) > 3);
  }
});

test('swap input matches the constant-liquidity formulas', () => {
  const liquidity = 10n ** 17n;
  const from = sqrtPriceX96AtTick(-196_260);
  const up = sqrtPriceX96AtTick(-196_260 + 1000);
  const down = sqrtPriceX96AtTick(-196_260 - 1000);
  // Independent float computation: 1,000 ticks scale sqrtP (about 5.476e-5 raw here) by 1.0001^500.
  const sqrtP = Number(from) / 2 ** 96;
  const move = 1.0001 ** 500 - 1;
  // Price up: pay currency1 (mUSDC) = L * dSqrtP, about 280,757 mUSDC.
  const quoteIn = Number(swapInputForMove(liquidity, from, up)) / 1e6;
  assert.ok(Math.abs(quoteIn - (1e17 * sqrtP * move) / 1e6) < 1, `quoteIn ${quoteIn}`);
  // Price down: pay currency0 (mWETH) = L * d(1/sqrtP), about 93.6 mWETH.
  const baseIn = Number(swapInputForMove(liquidity, from, down)) / 1e18;
  assert.ok(Math.abs(baseIn - ((1e17 / sqrtP) * move) / 1e18) < 0.001, `baseIn ${baseIn}`);
});
