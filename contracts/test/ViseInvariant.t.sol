// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {PoolSwapTest} from "v4-core/src/test/PoolSwapTest.sol";
import {TickMath} from "v4-core/src/libraries/TickMath.sol";
import {StateLibrary} from "v4-core/src/libraries/StateLibrary.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {PoolId} from "v4-core/src/types/PoolId.sol";
import {Currency} from "v4-core/src/types/Currency.sol";
import {SwapParams} from "v4-core/src/types/PoolOperation.sol";
import {ViseBase} from "./ViseBase.t.sol";
import {ViseHook} from "../src/ViseHook.sol";
import {MockERC20} from "../src/mocks/MockERC20.sol";
import "../src/libraries/ViseTypes.sol";

/// @notice Drives random deposits, purchases, swaps, time jumps, settlements, withdrawals and claims,
///         and checks the per-action invariants (payoff conservation, premium conservation, strict
///         out-of-range purchase, oracle immunity) as each action lands.
contract ViseHandler is Test {
    using StateLibrary for IPoolManager;

    ViseHook internal immutable hook;
    IPoolManager internal immutable manager;
    PoolSwapTest internal immutable swapRouter;
    MockERC20 internal immutable weth;
    MockERC20 internal immutable usdc;
    PoolId internal immutable id;
    int24 internal immutable T0;
    bool internal immutable quoteIsCurrency1;
    PoolKey internal key;

    address[] public actors;

    uint256 public deposits;
    uint256 public purchases;
    uint256 public settledItm;
    uint256 public settledOtm;
    uint256 public swappedSettlements;
    uint256 public withdrawals;

    uint256 public payoffConservationViolations;
    uint256 public premiumConservationViolations;
    uint256 public outOfRangeViolations;
    uint256 public oracleMutations;

    constructor(
        ViseHook hook_,
        IPoolManager manager_,
        PoolSwapTest swapRouter_,
        MockERC20 weth_,
        MockERC20 usdc_,
        PoolKey memory key_,
        PoolId id_,
        int24 t0,
        bool quoteIsCurrency1_
    ) {
        hook = hook_;
        manager = manager_;
        swapRouter = swapRouter_;
        weth = weth_;
        usdc = usdc_;
        key = key_;
        id = id_;
        T0 = t0;
        quoteIsCurrency1 = quoteIsCurrency1_;

        for (uint256 i; i < 4; ++i) {
            address actor = address(uint160(0xA11CE000 + i));
            actors.push(actor);
            weth.mint(actor, 1_000_000e18);
            usdc.mint(actor, 1_000_000_000e6);
            vm.startPrank(actor);
            weth.approve(address(hook), type(uint256).max);
            usdc.approve(address(hook), type(uint256).max);
            vm.stopPrank();
        }
        weth.mint(address(this), 10_000_000e18);
        usdc.mint(address(this), 30_000_000_000e6);
        weth.approve(address(swapRouter), type(uint256).max);
        usdc.approve(address(swapRouter), type(uint256).max);
    }

    function actorCount() external view returns (uint256) {
        return actors.length;
    }

    // --- Actions ---------------------------------------------------------------------------------

    function deposit(uint256 actorSeed, bool call, uint256 offsetSeed, uint256 amountSeed) external {
        (, int24 tick,,) = manager.getSlot0(id);
        int24 floor = (tick / 10) * 10;
        if (tick < 0 && tick % 10 != 0) floor -= 10;
        int24 offset = int24(int256(bound(offsetSeed, 0, 30))) * 10;

        // A range above the current tick holds currency0; one at or below it holds currency1.
        bool baseIsCurrency0 = quoteIsCurrency1;
        bool above = call == baseIsCurrency0;
        (int24 tickLower, int24 tickUpper) =
            above ? (floor + 10 + offset, floor + 30 + offset) : (floor - 20 - offset, floor - offset);
        uint256 amount = call ? bound(amountSeed, 0.1e18, 50e18) : bound(amountSeed, 300e6, 150_000e6);

        vm.prank(actors[actorSeed % actors.length]);
        try hook.depositOORLiquidity(key, tickLower, tickUpper, amount) {
            ++deposits;
        } catch {}
    }

    function buy(uint256 actorSeed, uint256 slotSeed, uint256 durationSeed, bool settleInQuote) external {
        uint256 slotCount = hook.nextSlotId() - 1;
        if (slotCount == 0) return;
        uint256 slotId = 1 + (slotSeed % slotCount);
        (address lp,, int24 tickLower, int24 tickUpper,,,,,) = hook.slots(slotId);
        (, int24 tick,,) = manager.getSlot0(id);
        Currency quote = Currency.wrap(address(usdc));

        uint256 lpBefore = hook.claimablePremiums(lp, quote);
        uint256 feeBefore = hook.protocolFees(quote);
        uint32 duration = uint32(bound(durationSeed, 120, 7200));

        vm.prank(actors[actorSeed % actors.length]);
        try hook.buyOption(slotId, duration, bytes32(0), type(uint256).max, settleInQuote) returns (uint256 optionId) {
            ++purchases;
            (,,,, OptionType optionType,, Currency collateral,, uint256 premium, uint256 bounty,,,,) =
                hook.options(optionId);

            uint256 lpShare = hook.claimablePremiums(lp, quote) - lpBefore;
            uint256 fee = hook.protocolFees(quote) - feeBefore;
            if (lpShare + fee + bounty != premium) ++premiumConservationViolations;

            // Strict single-sided, out of range at purchase: a Call locks base above spot, a Put locks quote below.
            bool heldCurrency0 = tick < tickLower;
            bool heldCurrency1 = tick >= tickUpper;
            bool collateralIsBase = Currency.unwrap(collateral) == address(weth);
            bool baseIsCurrency0 = quoteIsCurrency1;
            bool ok = (heldCurrency0 || heldCurrency1) && (collateralIsBase == (heldCurrency0 == baseIsCurrency0))
                && ((optionType == OptionType.CALL) == collateralIsBase);
            if (!ok) ++outOfRangeViolations;
        } catch {}
    }

    function swap(bool up, uint256 distanceSeed) external {
        (uint160 sqrtPriceX96, int24 tick,,) = manager.getSlot0(id);
        int24 distance = int24(int256(bound(distanceSeed, 1, 400)));
        int24 target = up ? tick + distance : tick - distance;
        if (target > T0 + 4000) target = T0 + 4000;
        if (target < T0 - 4000) target = T0 - 4000;
        uint160 limit = TickMath.getSqrtPriceAtTick(target);
        if (limit == sqrtPriceX96) return;
        swapRouter.swap(
            key,
            SwapParams({zeroForOne: limit < sqrtPriceX96, amountSpecified: -int256(1e30), sqrtPriceLimitX96: limit}),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ""
        );
    }

    function warp(uint256 secs) external {
        vm.warp(vm.getBlockTimestamp() + bound(secs, 1, 3600));
    }

    function settle(uint256 optionSeed, uint256 lateSeed) external {
        uint256 optionCount = hook.nextOptionId() - 1;
        if (optionCount == 0) return;
        // First active option at or after a random starting point.
        uint256 optionId;
        for (uint256 i; i < optionCount; ++i) {
            uint256 candidate = 1 + ((optionSeed % optionCount + i) % optionCount);
            (,,,,,,,,,,,,, OptionStatus status) = hook.options(candidate);
            if (status == OptionStatus.ACTIVE) {
                optionId = candidate;
                break;
            }
        }
        if (optionId == 0) return;

        (uint256 slotId,,,,,, Currency collateral, uint256 collateralAmount,,,, uint64 expiry,,) =
            hook.options(optionId);
        if (vm.getBlockTimestamp() < expiry) vm.warp(expiry + bound(lateSeed, 0, 600));
        (address lp,,,,,,,,) = hook.slots(slotId);

        bytes32 oracleBefore = _oracleFingerprint();
        uint256 claimsBefore = manager.balanceOf(address(hook), collateral.toId());
        uint256 lpClaimableBefore = hook.claimableUnlocked(lp, collateral);
        uint256 quoteOutBefore = usdc.balanceOf(address(manager));

        hook.settleOption(optionId);

        if (_oracleFingerprint() != oracleBefore) ++oracleMutations;
        // Everything that left the claim vault plus everything credited to the LP is exactly the collateral.
        uint256 left = claimsBefore - manager.balanceOf(address(hook), collateral.toId());
        uint256 credited = hook.claimableUnlocked(lp, collateral) - lpClaimableBefore;
        if (left + credited != collateralAmount) ++payoffConservationViolations;

        (,,,,,,,,,,,,, OptionStatus settled) = hook.options(optionId);
        if (settled == OptionStatus.SETTLED_ITM) {
            ++settledItm;
            if (usdc.balanceOf(address(manager)) < quoteOutBefore && Currency.unwrap(collateral) == address(weth)) {
                ++swappedSettlements;
            }
        } else {
            ++settledOtm;
        }
    }

    function withdraw(uint256 slotSeed) external {
        uint256 slotCount = hook.nextSlotId() - 1;
        if (slotCount == 0) return;
        uint256 slotId = 1 + (slotSeed % slotCount);
        (address lp,,,,,,,,) = hook.slots(slotId);
        vm.prank(lp);
        try hook.withdrawSlot(slotId) {
            ++withdrawals;
        } catch {}
    }

    function claim(uint256 actorSeed, bool base, bool premiums) external {
        address actor = actors[actorSeed % actors.length];
        Currency currency = Currency.wrap(base ? address(weth) : address(usdc));
        vm.prank(actor);
        if (premiums) {
            try hook.claimPremiums(currency) {} catch {}
        } else {
            try hook.claimUnlocked(currency) {} catch {}
        }
    }

    function _oracleFingerprint() internal view returns (bytes32) {
        (uint16 index, uint16 cardinality, int24 lastTick, uint32 lastTimestamp, int56 cumulative, uint112 variance) =
            hook.poolOracles(id);
        bytes memory packed = abi.encode(index, cardinality, lastTick, lastTimestamp, cumulative, variance);
        for (uint256 i; i < 32; ++i) {
            (uint32 ts, int56 c, bool initialized) = hook.observations(id, i);
            packed = abi.encode(packed, ts, c, initialized);
        }
        return keccak256(packed);
    }
}

abstract contract ViseInvariantTests is ViseBase {
    ViseHandler internal handler;

    function setUp() public override {
        super.setUp();
        handler =
            new ViseHandler(hook, manager, swapRouter, weth, usdc, key, id, T0, quoteIsCurrency1());
        targetContract(address(handler));
    }

    /// @notice 1. ERC-6909 solvency: the hook's claim balance covers, exactly, every active option's
    ///         collateral plus everything owed through `claimableUnlocked`.
    function invariant_erc6909Solvency() public view {
        _assertClaimsBacked(_base());
        _assertClaimsBacked(_quote());
    }

    function _assertClaimsBacked(Currency currency) internal view {
        uint256 owed;
        uint256 optionCount = hook.nextOptionId() - 1;
        for (uint256 optionId = 1; optionId <= optionCount; ++optionId) {
            (,,,,,, Currency collateral, uint256 amount,,,,,, OptionStatus status) = hook.options(optionId);
            if (status == OptionStatus.ACTIVE && collateral == currency) owed += amount;
        }
        uint256 actorCount = handler.actorCount();
        for (uint256 i; i < actorCount; ++i) {
            owed += hook.claimableUnlocked(handler.actors(i), currency);
        }
        assertEq(_claims(currency), owed, "ERC-6909 claims == active collateral + claimable");
    }

    /// @notice 2. Payoff conservation: buyerPayoff + lpReturn == collateral for every settlement.
    function invariant_payoffConservation() public view {
        assertEq(handler.payoffConservationViolations(), 0);
    }

    /// @notice 3. Premium conservation: lpShare + protocolFee + keeperBounty == premium, and the hook's
    ///         quote balance is exactly unclaimed premiums + protocol fees + escrowed bounties.
    function invariant_premiumConservation() public view {
        assertEq(handler.premiumConservationViolations(), 0);

        uint256 owed = hook.protocolFees(_quote());
        uint256 actorCount = handler.actorCount();
        for (uint256 i; i < actorCount; ++i) {
            owed += hook.claimablePremiums(handler.actors(i), _quote());
        }
        uint256 optionCount = hook.nextOptionId() - 1;
        for (uint256 optionId = 1; optionId <= optionCount; ++optionId) {
            (,,,,,,,,, uint256 bounty,,,, OptionStatus status) = hook.options(optionId);
            if (status == OptionStatus.ACTIVE) owed += bounty;
        }
        assertEq(usdc.balanceOf(address(hook)), owed, "quote held == premiums + fees + escrowed bounties");
        assertEq(weth.balanceOf(address(hook)), 0, "the hook never holds base as ERC-20");
    }

    /// @notice 4. Principal lock integrity: a locked slot cannot be withdrawn, by its LP or anyone.
    function invariant_lockedSlotsCannotBeWithdrawn() public {
        uint256 slotCount = hook.nextSlotId() - 1;
        for (uint256 slotId = 1; slotId <= slotCount; ++slotId) {
            (address lp,,,,, bool isLocked,,,) = hook.slots(slotId);
            if (!isLocked) continue;
            vm.prank(lp);
            try hook.withdrawSlot(slotId) {
                fail("locked slot was withdrawn");
            } catch (bytes memory reason) {
                assertEq(bytes4(reason), SlotLockedUntil.selector);
            }
        }
    }

    /// @notice 5. Strict single-sided out-of-range at purchase.
    function invariant_optionsOnlyOnOutOfRangeSlots() public view {
        assertEq(handler.outOfRangeViolations(), 0);
    }

    /// @notice 6. Oracle immunity: no settlement, including the in-quote settlement swap, changes the oracle.
    function invariant_settlementNeverMovesOracle() public view {
        assertEq(handler.oracleMutations(), 0);
    }

    function afterInvariant() public {
        emit log_named_uint("deposits", handler.deposits());
        emit log_named_uint("purchases", handler.purchases());
        emit log_named_uint("settled ITM", handler.settledItm());
        emit log_named_uint("  of which paid in quote via swap", handler.swappedSettlements());
        emit log_named_uint("settled OTM", handler.settledOtm());
        emit log_named_uint("withdrawals", handler.withdrawals());
    }
}

contract ViseInvariantQuoteIsCurrency1Test is ViseInvariantTests {
    function quoteIsCurrency1() internal pure override returns (bool) {
        return true;
    }
}

contract ViseInvariantQuoteIsCurrency0Test is ViseInvariantTests {
    function quoteIsCurrency1() internal pure override returns (bool) {
        return false;
    }
}
