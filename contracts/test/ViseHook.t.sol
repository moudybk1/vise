// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {IHooks} from "v4-core/src/interfaces/IHooks.sol";
import {FullMath} from "v4-core/src/libraries/FullMath.sol";
import {TickMath} from "v4-core/src/libraries/TickMath.sol";
import {StateLibrary} from "v4-core/src/libraries/StateLibrary.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {Currency} from "v4-core/src/types/Currency.sol";
import {BalanceDelta} from "v4-core/src/types/BalanceDelta.sol";
import {ModifyLiquidityParams, SwapParams} from "v4-core/src/types/PoolOperation.sol";
import {PoolSwapTest} from "v4-core/src/test/PoolSwapTest.sol";
import {PoolId, PoolIdLibrary} from "v4-core/src/types/PoolId.sol";
import {ImmutableState} from "v4-periphery/src/base/ImmutableState.sol";
import {ViseBase} from "./ViseBase.t.sol";
import {VisePricing} from "../src/libraries/VisePricing.sol";
import "../src/libraries/ViseTypes.sol";

abstract contract ViseHookTests is ViseBase {
    using StateLibrary for IPoolManager;

    uint256 internal constant CALL_SIZE = 5e18; // 5 mWETH
    uint256 internal constant PUT_SIZE = 15_000e6; // 15,000 mUSDC
    /// @dev One unit of liquidity in a 20-tick range near 3,000 is ~18 wei of mWETH.
    uint256 internal constant DUST = 100;

    function _option(uint256 optionId) internal view returns (OptionPosition memory o) {
        (
            o.slotId,
            o.poolId,
            o.buyer,
            o.buyerEnsNode,
            o.optionType,
            o.strikeTick,
            o.collateralCurrency,
            o.collateralAmount,
            o.premiumPaid,
            o.keeperBounty,
            o.createdAt,
            o.expiry,
            o.settleInQuote,
            o.status
        ) = hook.options(optionId);
    }

    function _slot(uint256 slotId) internal view returns (LiquiditySlot memory s) {
        (
            s.lpOwner,
            s.poolId,
            s.tickLower,
            s.tickUpper,
            s.liquidity,
            s.isLocked,
            s.withdrawn,
            s.activeOptionId,
            s.totalPremiumEarned
        ) = hook.slots(slotId);
    }

    /// @dev Q * (1 - K / P) from sqrt prices, independent of the tick-distance form the contract uses.
    function _expectedPayoff(uint256 collateral, int24 strikeTick, int24 twapTick) internal pure returns (uint256) {
        int24 lower = strikeTick < twapTick ? strikeTick : twapTick;
        int24 upper = strikeTick < twapTick ? twapTick : strikeTick;
        uint256 root = FullMath.mulDiv(TickMath.getSqrtPriceAtTick(lower), 1e18, TickMath.getSqrtPriceAtTick(upper));
        return collateral - FullMath.mulDiv(collateral, root * root, 1e36);
    }

    // --- Pool setup ------------------------------------------------------------------------------

    function test_poolConfig_recordsOrientation() public view {
        (Currency base, Currency quote, bool q1, bool initialized, uint32 window,,,,,) = hook.poolConfigs(id);
        assertEq(Currency.unwrap(base), address(weth));
        assertEq(Currency.unwrap(quote), address(usdc));
        assertEq(q1, quoteIsCurrency1());
        assertTrue(initialized);
        assertEq(window, TWAP_WINDOW);

        (,,,, uint128 variance, uint256 sigma) = hook.getPoolState(id);
        assertEq(variance, 0.16e18, "variance seeded at minSigma^2");
        assertEq(sigma, 0.4e18);
    }

    function test_hookPermissions_onlyTwoFlags() public view {
        uint160 flags = uint160(address(hook)) & 0x3FFF;
        assertEq(flags, (1 << 12) | (1 << 6), "afterInitialize + afterSwap only");
    }

    function test_initialize_unlistedPool_reverts() public {
        PoolKey memory other = key;
        other.fee = 3000;
        vm.expectRevert();
        manager.initialize(other, TickMath.getSqrtPriceAtTick(T0));
    }

    function test_allowPool_guards() public {
        PoolKey memory other = key;
        other.fee = 3000;
        PoolParams memory p = _params();

        vm.expectRevert(NotGuardian.selector);
        hook.allowPool(other, p);

        vm.startPrank(guardian);
        p.quoteCurrency = Currency.wrap(address(0xdead));
        vm.expectRevert(InvalidPoolParams.selector);
        hook.allowPool(other, p);

        p = _params();
        p.minDuration = TWAP_WINDOW - 1;
        vm.expectRevert(InvalidPoolParams.selector);
        hook.allowPool(other, p);

        vm.expectRevert(PoolAlreadyInitialized.selector);
        hook.allowPool(key, _params());
        vm.stopPrank();
    }

    // --- Deposit ---------------------------------------------------------------------------------

    function test_deposit_call_addsSingleSidedLiquidity() public {
        uint256 before = weth.balanceOf(lp);
        uint256 slotId = _depositCall(10, CALL_SIZE);

        LiquiditySlot memory s = _slot(slotId);
        assertEq(slotId, 1);
        assertEq(s.lpOwner, lp);
        assertGt(s.liquidity, 0);
        assertEq(_positionLiquidity(slotId), s.liquidity, "liquidity is on the curve");

        (bool oor, OptionType t, Currency collateral, uint256 amount, int24 strike) = hook.previewSlot(slotId);
        assertTrue(oor);
        assertEq(uint8(t), uint8(OptionType.CALL));
        assertEq(Currency.unwrap(collateral), address(weth));
        assertEq(strike, (s.tickLower + s.tickUpper) / 2);
        assertApproxEqAbs(amount, CALL_SIZE, DUST, "collateral equals the deposit to within rounding");
        assertLe(before - weth.balanceOf(lp), CALL_SIZE, "never pulls more than the stated amount");
        assertApproxEqAbs(before - weth.balanceOf(lp), CALL_SIZE, DUST);
    }

    function test_deposit_put_addsSingleSidedLiquidity() public {
        uint256 before = usdc.balanceOf(lp);
        uint256 slotId = _depositPut(10, PUT_SIZE);

        (bool oor, OptionType t, Currency collateral, uint256 amount,) = hook.previewSlot(slotId);
        assertTrue(oor);
        assertEq(uint8(t), uint8(OptionType.PUT));
        assertEq(Currency.unwrap(collateral), address(usdc));
        assertApproxEqAbs(amount, PUT_SIZE, DUST);
        assertApproxEqAbs(before - usdc.balanceOf(lp), PUT_SIZE, DUST);
    }

    function test_deposit_inRange_reverts() public {
        vm.prank(lp);
        vm.expectRevert(SlotNotOutOfRange.selector);
        hook.depositOORLiquidity(key, T0 - WIDTH, T0 + WIDTH, CALL_SIZE);
    }

    function test_deposit_belowMinNotional_reverts() public {
        (int24 tickLower, int24 tickUpper) = _putRange(10);
        vm.prank(lp);
        vm.expectRevert(abi.encodeWithSelector(SlotBelowMinNotional.selector, 50e6, MIN_NOTIONAL));
        hook.depositOORLiquidity(key, tickLower, tickUpper, 50e6);
    }

    function test_deposit_whenPaused_reverts() public {
        vm.prank(guardian);
        hook.setPaused(true);
        (int24 tickLower, int24 tickUpper) = _callRange(10);
        vm.prank(lp);
        vm.expectRevert(EntryPaused.selector);
        hook.depositOORLiquidity(key, tickLower, tickUpper, CALL_SIZE);
    }

    // --- Buy -------------------------------------------------------------------------------------

    function test_buy_clampsCollateralIntoERC6909AndSplitsPremium() public {
        uint256 slotId = _depositCall(10, CALL_SIZE);
        (,,, uint256 previewCollateral,) = hook.previewSlot(slotId);
        uint256 quoted = hook.quotePremium(slotId, 3600);
        assertGt(quoted, MIN_PREMIUM, "a near-the-money 1h call on 5 mWETH prices above the floor");

        uint256 buyerBefore = usdc.balanceOf(buyer);
        uint256 lpWethBefore = weth.balanceOf(lp);
        uint256 optionId = _buy(slotId, 3600, false);

        OptionPosition memory o = _option(optionId);
        assertEq(o.premiumPaid, quoted, "premium is exactly the quote");
        assertEq(buyerBefore - usdc.balanceOf(buyer), quoted);
        assertEq(o.collateralAmount, previewCollateral, "locked collateral equals the preview");
        assertEq(uint8(o.optionType), uint8(OptionType.CALL));
        assertEq(o.expiry, _now() + 3600);
        assertEq(uint8(o.status), uint8(OptionStatus.ACTIVE));

        // Collateral left the curve and sits in the PoolManager as ERC-6909 claims. No ERC-20 moved.
        assertEq(_positionLiquidity(slotId), 0, "liquidity is off the curve");
        assertEq(_claims(_base()), o.collateralAmount, "claims minted for the exact collateral");
        assertEq(weth.balanceOf(lp), lpWethBefore);
        assertEq(weth.balanceOf(address(hook)), 0);

        // 94 / 4 / 2, all in quote, nothing lost to rounding.
        uint256 lpShare = hook.claimablePremiums(lp, _quote());
        uint256 fee = hook.protocolFees(_quote());
        assertEq(lpShare, (quoted * 9400) / 10_000);
        assertEq(o.keeperBounty, (quoted * 200) / 10_000);
        assertEq(lpShare + fee + o.keeperBounty, quoted, "premium conservation");
        assertEq(usdc.balanceOf(address(hook)), quoted);

        LiquiditySlot memory s = _slot(slotId);
        assertTrue(s.isLocked);
        assertEq(s.activeOptionId, optionId);
        assertEq(s.totalPremiumEarned, lpShare);
    }

    function test_buy_guards() public {
        uint256 slotId = _depositCall(10, CALL_SIZE);
        uint256 quoted = hook.quotePremium(slotId, 3600);

        vm.startPrank(buyer);
        vm.expectRevert(abi.encodeWithSelector(PremiumExceedsMax.selector, quoted, quoted - 1));
        hook.buyOption(slotId, 3600, bytes32(0), quoted - 1, false);

        vm.expectRevert(InvalidDuration.selector);
        hook.buyOption(slotId, MIN_DURATION - 1, bytes32(0), type(uint256).max, false);

        vm.expectRevert(InvalidDuration.selector);
        hook.buyOption(slotId, MAX_DURATION + 1, bytes32(0), type(uint256).max, false);

        vm.expectRevert(SlotNotAvailable.selector);
        hook.buyOption(999, 3600, bytes32(0), type(uint256).max, false);

        hook.buyOption(slotId, 3600, bytes32(0), quoted, false);
        vm.expectRevert(SlotAlreadyLocked.selector);
        hook.buyOption(slotId, 3600, bytes32(0), type(uint256).max, false);
        vm.stopPrank();
    }

    function test_buy_slotDriftedInRange_reverts() public {
        uint256 slotId = _depositCall(10, CALL_SIZE);
        _movePriceTo(20); // spot now inside the slot's range
        vm.expectRevert(SlotNotOutOfRange.selector);
        hook.quotePremium(slotId, 3600);
        vm.prank(buyer);
        vm.expectRevert(SlotNotOutOfRange.selector);
        hook.buyOption(slotId, 3600, bytes32(0), type(uint256).max, false);
    }

    function test_buy_whenPaused_reverts_butExitsStillWork() public {
        uint256 slotId = _depositCall(10, CALL_SIZE);
        uint256 lockedSlot = _depositCall(40, CALL_SIZE);
        uint256 optionId = _buy(lockedSlot, MIN_DURATION, false);

        vm.prank(guardian);
        hook.setPaused(true);

        vm.prank(buyer);
        vm.expectRevert(EntryPaused.selector);
        hook.buyOption(slotId, 3600, bytes32(0), type(uint256).max, false);

        // Every exit keeps working while paused.
        vm.prank(lp);
        hook.claimPremiums(_quote());
        vm.prank(lp);
        hook.withdrawSlot(slotId);
        _skip(MIN_DURATION);
        hook.settleOption(optionId);
    }

    function test_premium_farOutOfTheMoney_isTheFloor() public {
        uint256 slotId = _depositCall(2000, CALL_SIZE); // ~22% above spot
        assertEq(hook.quotePremium(slotId, MIN_DURATION), MIN_PREMIUM);
    }

    function test_premium_risesWithDurationAndVolatility() public {
        uint256 slotId = _depositCall(10, CALL_SIZE);
        uint256 short_ = hook.quotePremium(slotId, 1800);
        uint256 long_ = hook.quotePremium(slotId, 14_400);
        assertGt(long_, short_, "longer tenor costs more");

        // A sharp move and back lifts realized volatility without changing spot.
        _movePriceTo(-300);
        _skip(12);
        _movePriceTo(0);
        (,,,,, uint256 sigma) = hook.getPoolState(id);
        assertGt(sigma, 0.4e18);
        assertGt(hook.quotePremium(slotId, 1800), short_, "higher volatility costs more");
    }

    function test_premium_matchesBrennerSubrahmanyamByHand() public pure {
        // 15,000 notional, sigma 60%, 1h, 0.5% out of the money.
        // sigma*sqrt(tau) = 0.6 * sqrt(3600 / 31,536,000) = 0.0064106
        // ATM = 15,000 * 0.398942 * 0.0064106 = 38.3617
        // decay = exp(-1.2 * 0.005 / 0.0064106) = exp(-0.93595) = 0.39221
        // premium = 15.046
        uint256 premium = VisePricing.premium(15_000e6, 0.6e18, 3600, 0.005e18, 1e6);
        assertApproxEqRel(premium, 15.046e6, 0.001e18);
    }

    // --- Lock guard ------------------------------------------------------------------------------

    function test_withdraw_whileLocked_revertsForAnyCaller() public {
        uint256 slotId = _depositCall(10, CALL_SIZE);
        uint256 optionId = _buy(slotId, 3600, false);
        uint64 expiry = _option(optionId).expiry;

        vm.prank(lp);
        vm.expectRevert(abi.encodeWithSelector(SlotLockedUntil.selector, expiry));
        hook.withdrawSlot(slotId);

        vm.prank(buyer);
        vm.expectRevert(abi.encodeWithSelector(SlotLockedUntil.selector, expiry));
        hook.withdrawSlot(slotId);
    }

    function test_withdraw_unlockedSlot_returnsPrincipal() public {
        uint256 slotId = _depositCall(10, CALL_SIZE);
        uint256 before = weth.balanceOf(lp);

        vm.prank(buyer);
        vm.expectRevert(NotSlotOwner.selector);
        hook.withdrawSlot(slotId);

        vm.prank(lp);
        hook.withdrawSlot(slotId);
        assertApproxEqAbs(weth.balanceOf(lp) - before, CALL_SIZE, DUST);
        assertTrue(_slot(slotId).withdrawn);

        vm.prank(lp);
        vm.expectRevert(SlotNotAvailable.selector);
        hook.withdrawSlot(slotId);
    }

    function test_claimPremiums_whileLocked() public {
        uint256 slotId = _depositCall(10, CALL_SIZE);
        _buy(slotId, 3600, false);
        uint256 owed = hook.claimablePremiums(lp, _quote());
        uint256 before = usdc.balanceOf(lp);

        vm.prank(lp);
        hook.claimPremiums(_quote());
        assertEq(usdc.balanceOf(lp) - before, owed);
        assertEq(hook.claimablePremiums(lp, _quote()), 0);

        vm.prank(lp);
        vm.expectRevert(NothingToClaim.selector);
        hook.claimPremiums(_quote());
    }

    // --- Settlement ------------------------------------------------------------------------------

    function test_settle_beforeExpiry_reverts() public {
        uint256 optionId = _buy(_depositCall(10, CALL_SIZE), 3600, false);
        uint64 expiry = _option(optionId).expiry;
        vm.warp(expiry - 1);
        vm.expectRevert(abi.encodeWithSelector(OptionNotExpired.selector, expiry));
        hook.settleOption(optionId);
    }

    function test_settle_outOfTheMoney_reseatsLiquidity() public {
        uint256 slotId = _depositCall(10, CALL_SIZE);
        uint256 optionId = _buy(slotId, 3600, false);
        OptionPosition memory o = _option(optionId);

        vm.warp(o.expiry);
        uint256 keeperBefore = usdc.balanceOf(keeper);
        vm.prank(keeper);
        hook.settleOption(optionId);

        assertEq(uint8(_option(optionId).status), uint8(OptionStatus.SETTLED_OTM));
        assertEq(usdc.balanceOf(keeper) - keeperBefore, o.keeperBounty, "keeper bounty paid in quote");

        LiquiditySlot memory s = _slot(slotId);
        assertFalse(s.isLocked);
        assertFalse(s.withdrawn);
        assertEq(s.activeOptionId, 0);
        assertGt(s.liquidity, 0);
        assertEq(_positionLiquidity(slotId), s.liquidity, "liquidity is back on the curve");

        // Whatever could not be re-seated (rounding dust) is claimable; the claim balance matches it exactly.
        uint256 dust = hook.claimableUnlocked(lp, _base());
        assertLe(dust, DUST);
        assertEq(_claims(_base()), dust);

        // The slot can be sold again, and the LP can still leave with the principal.
        _buy(slotId, 3600, false);
        _skip(3600);
        hook.settleOption(2);
        uint256 before = weth.balanceOf(lp);
        vm.prank(lp);
        hook.withdrawSlot(slotId);
        assertApproxEqAbs(weth.balanceOf(lp) - before, CALL_SIZE, 2 * DUST);

        vm.expectRevert(OptionNotActive.selector);
        hook.settleOption(optionId);
    }

    function test_settle_outOfTheMoney_spotDriftedInRange_creditsClaimable() public {
        uint256 slotId = _depositCall(10, CALL_SIZE);
        uint256 optionId = _buy(slotId, 3600, false);
        OptionPosition memory o = _option(optionId);

        _movePriceTo(15); // inside the slot's range, still below the strike
        vm.warp(o.expiry);
        hook.settleOption(optionId);

        assertEq(uint8(_option(optionId).status), uint8(OptionStatus.SETTLED_OTM));
        LiquiditySlot memory s = _slot(slotId);
        assertTrue(s.withdrawn, "slot is closed");
        assertEq(s.liquidity, 0);
        assertEq(_positionLiquidity(slotId), 0, "nothing was re-seated");
        assertEq(hook.claimableUnlocked(lp, _base()), o.collateralAmount, "all collateral is claimable");

        uint256 before = weth.balanceOf(lp);
        vm.prank(lp);
        hook.claimUnlocked(_base());
        assertEq(weth.balanceOf(lp) - before, o.collateralAmount);
        assertEq(_claims(_base()), 0);
    }

    function test_settle_inTheMoney_call_paysBaseAndKeepsStrikeValueForLP() public {
        uint256 slotId = _depositCall(10, CALL_SIZE);
        uint256 optionId = _buy(slotId, 3600, false);
        OptionPosition memory o = _option(optionId);

        _movePriceTo(200); // ~2% above the start, well past the strike
        vm.warp(o.expiry);
        (int24 twapTick, uint256 payoff, uint256 lpReturn, bool expired) = hook.previewSettlement(optionId);
        assertTrue(expired);
        assertEq(twapTick, _spotTick(), "no swap inside the window: TWAP equals the last tick");

        uint256 buyerBefore = weth.balanceOf(buyer);
        vm.prank(keeper);
        hook.settleOption(optionId);

        assertEq(uint8(_option(optionId).status), uint8(OptionStatus.SETTLED_ITM));
        assertApproxEqRel(payoff, _expectedPayoff(o.collateralAmount, o.strikeTick, twapTick), 1e12);
        assertGt(payoff, 0);
        assertEq(payoff + lpReturn, o.collateralAmount, "payoff conservation");
        assertEq(weth.balanceOf(buyer) - buyerBefore, payoff, "buyer paid in base");
        assertEq(hook.claimableUnlocked(lp, _base()), lpReturn);
        assertEq(_claims(_base()), lpReturn, "claims back the LP's part exactly");

        // The LP's retained base is worth the strike value of the whole collateral: Q * K / P.
        assertApproxEqRel(lpReturn, o.collateralAmount - _expectedPayoff(o.collateralAmount, o.strikeTick, twapTick), 1e12);

        LiquiditySlot memory s = _slot(slotId);
        assertTrue(s.withdrawn);
        assertFalse(s.isLocked);
    }

    function test_settle_inTheMoney_call_settleInQuote_swapsWithoutTouchingOracle() public {
        uint256 slotId = _depositCall(10, CALL_SIZE);
        uint256 optionId = _buy(slotId, 3600, true);
        OptionPosition memory o = _option(optionId);

        _movePriceTo(200);
        vm.warp(o.expiry);
        (, uint256 payoff, uint256 lpReturn,) = hook.previewSettlement(optionId);
        (uint160 sqrtPriceX96,,,,,) = hook.getPoolState(id);
        uint256 payoffValueInQuote = VisePricing.quoteValueOfBase(payoff, sqrtPriceX96, quoteIsCurrency1());

        bytes32 oracleBefore = _oracleFingerprint();
        uint256 usdcBefore = usdc.balanceOf(buyer);
        uint256 wethBefore = weth.balanceOf(buyer);
        vm.prank(keeper);
        hook.settleOption(optionId);

        assertEq(_oracleFingerprint(), oracleBefore, "the settlement swap left the oracle untouched");
        assertEq(weth.balanceOf(buyer), wethBefore, "nothing paid in base");
        uint256 received = usdc.balanceOf(buyer) - usdcBefore;
        assertApproxEqRel(received, payoffValueInQuote, 0.002e18, "paid in quote at the pool price, less the swap fee");
        assertLt(received, payoffValueInQuote);
        assertEq(hook.claimableUnlocked(lp, _base()), lpReturn);
        assertEq(_claims(_base()), lpReturn);
    }

    function test_settle_inQuote_priceAlreadyPastLimit_fallsBackToBase() public {
        uint256 slotId = _depositCall(10, CALL_SIZE);
        uint256 optionId = _buy(slotId, MIN_DURATION, true);
        OptionPosition memory o = _option(optionId);

        // TWAP settles high, then spot is pushed far below it in the settlement block:
        // selling base there would be worse than the slippage bound, so the buyer is paid in base.
        _movePriceTo(400);
        vm.warp(o.expiry);
        _movePriceTo(100);
        (, uint256 payoff,,) = hook.previewSettlement(optionId);
        assertGt(payoff, 0);

        uint256 wethBefore = weth.balanceOf(buyer);
        uint256 usdcBefore = usdc.balanceOf(buyer);
        hook.settleOption(optionId);
        assertEq(weth.balanceOf(buyer) - wethBefore, payoff);
        assertEq(usdc.balanceOf(buyer), usdcBefore);
    }

    function test_settle_inTheMoney_put_paysQuoteBoundedByCollateral() public {
        uint256 slotId = _depositPut(10, PUT_SIZE);
        uint256 optionId = _buy(slotId, 3600, false);
        OptionPosition memory o = _option(optionId);
        assertEq(uint8(o.optionType), uint8(OptionType.PUT));
        assertEq(_claims(_quote()), o.collateralAmount);

        _movePriceTo(-200);
        vm.warp(o.expiry);
        (int24 twapTick, uint256 payoff, uint256 lpReturn,) = hook.previewSettlement(optionId);

        uint256 buyerBefore = usdc.balanceOf(buyer);
        hook.settleOption(optionId);

        assertEq(uint8(_option(optionId).status), uint8(OptionStatus.SETTLED_ITM));
        assertApproxEqRel(payoff, _expectedPayoff(o.collateralAmount, o.strikeTick, twapTick), 1e12);
        assertEq(payoff + lpReturn, o.collateralAmount);
        assertEq(usdc.balanceOf(buyer) - buyerBefore, payoff);
        assertEq(hook.claimableUnlocked(lp, _quote()), lpReturn);
        assertEq(_claims(_quote()), lpReturn);
    }

    function test_settle_outOfTheMoney_put_reseats() public {
        uint256 slotId = _depositPut(10, PUT_SIZE);
        uint256 optionId = _buy(slotId, 3600, false);
        _movePriceTo(100); // price up: the put expires worthless
        vm.warp(_option(optionId).expiry);
        hook.settleOption(optionId);
        assertEq(uint8(_option(optionId).status), uint8(OptionStatus.SETTLED_OTM));
        assertEq(_positionLiquidity(slotId), _slot(slotId).liquidity);
        assertGt(_slot(slotId).liquidity, 0);
    }

    function test_settle_sameBlockPriceSpike_cannotForceInTheMoney() public {
        uint256 optionId = _buy(_depositCall(10, CALL_SIZE), 3600, false);
        vm.warp(_option(optionId).expiry);

        // Flash-loan style: push spot far past the strike and settle in the same block.
        _movePriceTo(500);
        (int24 twapTick, uint256 payoff,,) = hook.previewSettlement(optionId);
        assertEq(payoff, 0, "the spike has zero weight in the TWAP");
        assertEq(twapTick, T0);
        hook.settleOption(optionId);
        assertEq(uint8(_option(optionId).status), uint8(OptionStatus.SETTLED_OTM));
    }

    function test_settle_twapWeightsTimeInsideTheWindow() public {
        uint256 optionId = _buy(_depositCall(10, CALL_SIZE), 3600, false);
        uint64 expiry = _option(optionId).expiry;

        // Price jumps 300 ticks, 10 seconds before expiry: it carries 10/30 of the window.
        vm.warp(expiry - 10);
        _movePriceTo(300);
        int24 moved = _spotTick() - T0;
        vm.warp(expiry);
        (int24 twapTick,,,) = hook.previewSettlement(optionId);
        assertApproxEqAbs(twapTick - T0, (moved * 10) / int24(uint24(TWAP_WINDOW)), 1);
    }

    function test_settle_blockedBuyer_cannotStopSettlement() public {
        uint256 slotId = _depositCall(10, CALL_SIZE);
        uint256 optionId = _buy(slotId, 3600, false);
        _movePriceTo(200);
        vm.warp(_option(optionId).expiry);
        (, uint256 payoff, uint256 lpReturn,) = hook.previewSettlement(optionId);

        // The token refuses transfers to the buyer (a blocklist, say).
        vm.mockCallRevert(address(weth), abi.encodeWithSelector(weth.transfer.selector, buyer), "blocked");
        hook.settleOption(optionId);
        vm.clearMockedCalls();

        assertEq(uint8(_option(optionId).status), uint8(OptionStatus.SETTLED_ITM));
        assertEq(hook.claimableUnlocked(buyer, _base()), payoff, "payoff parked as a claim");
        assertEq(_claims(_base()), payoff + lpReturn);

        uint256 before = weth.balanceOf(buyer);
        vm.prank(buyer);
        hook.claimUnlocked(_base());
        assertEq(weth.balanceOf(buyer) - before, payoff);
    }

    // --- Swap fees earned while in range ----------------------------------------------------------

    function test_buy_creditsSwapFeesToLP_andExcludesThemFromCollateral() public {
        uint256 slotId = _depositCall(10, CALL_SIZE);
        // Price trades up through the slot and back: the slot earns fees in both tokens.
        _movePriceTo(60);
        _movePriceTo(0);
        (bool oor,,, uint256 previewCollateral,) = hook.previewSlot(slotId);
        assertTrue(oor);

        uint256 optionId = _buy(slotId, 3600, false);
        OptionPosition memory o = _option(optionId);
        uint256 feeBase = hook.claimableUnlocked(lp, _base());
        uint256 feeQuote = hook.claimableUnlocked(lp, _quote());
        assertGt(feeBase, 0);
        assertGt(feeQuote, 0);
        assertEq(o.collateralAmount, previewCollateral, "fees are not counted as collateral");
        assertEq(_claims(_base()), o.collateralAmount + feeBase);
        assertEq(_claims(_quote()), feeQuote);

        uint256 before = usdc.balanceOf(lp);
        vm.prank(lp);
        hook.claimUnlocked(_quote());
        assertEq(usdc.balanceOf(lp) - before, feeQuote);
    }

    // --- Oracle ----------------------------------------------------------------------------------

    function test_oracle_recordsOneObservationPerSwapBlock() public {
        (uint16 index, uint16 cardinality,,,,) = hook.poolOracles(id);
        assertEq(index, 0);
        assertEq(cardinality, 1);

        _skip(12);
        _movePriceTo(50);
        _movePriceTo(80); // same block: no new observation
        (index, cardinality,,,,) = hook.poolOracles(id);
        assertEq(index, 1);
        assertEq(cardinality, 2);

        (uint32 ts, int56 cumulative, bool initialized) = hook.observations(id, 1);
        assertEq(ts, _now());
        assertEq(cumulative, int56(T0) * 12, "the pre-swap tick accrued for 12 seconds");
        assertTrue(initialized);
    }

    function test_oracle_ringBufferWraps() public {
        for (uint256 i; i < 40; ++i) {
            _skip(12);
            _movePriceTo(i % 2 == 0 ? int24(40) : int24(-40));
        }
        (uint16 index, uint16 cardinality,,,,) = hook.poolOracles(id);
        assertEq(cardinality, 32);
        assertEq(index, 40 % 32);
        (,, int24 twapTick,,,) = hook.getPoolState(id);
        assertApproxEqAbs(twapTick, T0, 45, "TWAP stays between the two alternating prices");
    }

    function test_oracle_emaVarianceMove_isCappedPerSwap() public {
        _skip(12);
        _movePriceTo(3000); // far more than MAX_TICK_DELTA
        (,,,, uint128 variance,) = hook.getPoolState(id);
        // 0.94 * 0.16 + 0.06 * (1000^2 * 1e-8 * 31,536,000 / 12)
        uint256 expected = (uint256(0.16e18) * 94 + ((1000 * 1000 * 1e10 * uint256(31_536_000)) / 12) * 6) / 100;
        assertEq(variance, expected);
    }

    function test_afterSwap_antiPollutionGuard_skipsTaggedSelfSwap() public {
        bytes32 before_ = _oracleFingerprint();
        SwapParams memory params = SwapParams({zeroForOne: true, amountSpecified: -1, sqrtPriceLimitX96: 0});
        bytes memory tag = abi.encode(hook.INTERNAL_SETTLEMENT_MAGIC());
        _skip(60);

        vm.prank(address(manager));
        hook.afterSwap(address(hook), key, params, BalanceDelta.wrap(0), tag);
        assertEq(_oracleFingerprint(), before_, "tagged swap from the hook itself is ignored");

        // The tag alone is not enough: anyone can pass hookData, nobody else can be `sender == hook`.
        vm.prank(address(manager));
        hook.afterSwap(address(this), key, params, BalanceDelta.wrap(0), tag);
        assertTrue(_oracleFingerprint() != before_, "a public swap with the tag still updates the oracle");
    }

    // --- Callback hardening ----------------------------------------------------------------------

    function test_unlockCallback_onlyPoolManager() public {
        vm.expectRevert(ImmutableState.NotPoolManager.selector);
        hook.unlockCallback(abi.encode(UnlockAction.CLAIM_UNLOCKED, uint256(1), uint256(2), uint256(3)));
    }

    function test_unlockCallback_fromPoolManagerWithoutPendingUnlock_reverts() public {
        vm.prank(address(manager));
        vm.expectRevert(UnexpectedUnlock.selector);
        hook.unlockCallback(abi.encode(UnlockAction.CLAIM_UNLOCKED, uint256(1), uint256(2), uint256(3)));
    }

    function test_hookCallbacks_onlyPoolManager() public {
        SwapParams memory params = SwapParams({zeroForOne: true, amountSpecified: -1, sqrtPriceLimitX96: 0});
        vm.expectRevert(ImmutableState.NotPoolManager.selector);
        hook.afterSwap(address(this), key, params, BalanceDelta.wrap(0), "");
        vm.expectRevert(ImmutableState.NotPoolManager.selector);
        hook.afterInitialize(address(this), key, 0, 0);
    }

    // --- Protocol fees ---------------------------------------------------------------------------

    function test_claimProtocolFees_paysTreasury() public {
        _buy(_depositCall(10, CALL_SIZE), 3600, false);
        uint256 fee = hook.protocolFees(_quote());
        assertGt(fee, 0);
        hook.claimProtocolFees(_quote());
        assertEq(usdc.balanceOf(treasury), fee);
        assertEq(hook.protocolFees(_quote()), 0);
    }

    // --- Fuzz: settlement math -------------------------------------------------------------------

    function testFuzz_settlementPayoff_neverExceedsCollateral(
        uint128 collateral,
        int24 strikeTick,
        int24 twapTick,
        bool q1,
        bool isPut
    ) public pure {
        strikeTick = int24(bound(strikeTick, TickMath.MIN_TICK, TickMath.MAX_TICK));
        twapTick = int24(bound(twapTick, TickMath.MIN_TICK, TickMath.MAX_TICK));
        OptionType t = isPut ? OptionType.PUT : OptionType.CALL;
        uint256 payoff = VisePricing.settlementPayoff(collateral, strikeTick, twapTick, q1, t);
        assertLe(payoff, collateral, "solvent on every price path");

        // In the money exactly when the price is past the strike in the buyer's direction.
        bool priceAboveStrike = q1 ? twapTick > strikeTick : twapTick < strikeTick;
        bool priceBelowStrike = q1 ? twapTick < strikeTick : twapTick > strikeTick;
        if (isPut ? !priceBelowStrike : !priceAboveStrike) assertEq(payoff, 0);
    }

    function testFuzz_split_conservesPremium(uint128 premium) public pure {
        (uint256 lpShare, uint256 bounty, uint256 fee) = VisePricing.split(premium);
        assertEq(lpShare + bounty + fee, premium);
        assertEq(lpShare, (uint256(premium) * 94) / 100);
    }

    function testFuzz_premium_neverBelowFloor(uint96 notional, uint64 sigma, uint32 duration, uint64 moneyness)
        public
        pure
    {
        sigma = uint64(bound(sigma, 0.01e18, 10e18));
        duration = uint32(bound(duration, 1, 86_400));
        assertGe(VisePricing.premium(notional, sigma, duration, moneyness, 1e6), 1e6);
    }
}

contract ViseHookQuoteIsCurrency1Test is ViseHookTests {
    function quoteIsCurrency1() internal pure override returns (bool) {
        return true;
    }
}

contract ViseHookQuoteIsCurrency0Test is ViseHookTests {
    function quoteIsCurrency1() internal pure override returns (bool) {
        return false;
    }
}

/// @notice Incremental gas the hook adds to a public swap: the same swap on the hooked pool and on an
///         identical pool without a hook. Foundry's isolate mode runs each swap as its own
///         transaction, so cold storage is charged the way mainnet charges it.
contract ViseHookGasTest is ViseBase {
    using PoolIdLibrary for PoolKey;

    PoolKey internal plainKey;

    function quoteIsCurrency1() internal pure override returns (bool) {
        return true;
    }

    function setUp() public override {
        super.setUp();
        plainKey = key;
        plainKey.hooks = IHooks(address(0));
        manager.initialize(plainKey, TickMath.getSqrtPriceAtTick(T0));
        liquidityRouter.modifyLiquidity(
            plainKey,
            ModifyLiquidityParams({tickLower: T0 - 6000, tickUpper: T0 + 6000, liquidityDelta: 5e18, salt: bytes32(0)}),
            ""
        );
        // One swap on each pool first, so the measured swaps are steady state: the ring buffer write
        // overwrites a slot and neither pool pays first-touch storage costs.
        _skip(12);
        _swapSmall(key);
        _swapSmall(plainKey);
        _skip(12);
    }

    function _swapSmall(PoolKey memory k) internal {
        swapRouter.swap(
            k,
            SwapParams({zeroForOne: true, amountSpecified: -1e15, sqrtPriceLimitX96: TickMath.MIN_SQRT_PRICE + 1}),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ""
        );
    }

    function test_afterSwap_incrementalGas_firstSwapOfBlock() public {
        _swapSmall(plainKey);
        uint256 plain = vm.lastCallGas().gasTotalUsed;
        _swapSmall(key);
        uint256 hooked = vm.lastCallGas().gasTotalUsed;
        emit log_named_uint("swap without hook", plain);
        emit log_named_uint("swap with ViseHook", hooked);
        emit log_named_uint("incremental gas", hooked - plain);
        assertLt(hooked - plain, 25_000, "NFR: under 25,000 gas added per swap");
    }
}
