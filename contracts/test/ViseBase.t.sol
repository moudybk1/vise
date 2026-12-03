// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Test} from "forge-std/Test.sol";
import {PoolManager} from "v4-core/src/PoolManager.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {IHooks} from "v4-core/src/interfaces/IHooks.sol";
import {PoolSwapTest} from "v4-core/src/test/PoolSwapTest.sol";
import {PoolModifyLiquidityTest} from "v4-core/src/test/PoolModifyLiquidityTest.sol";
import {Hooks} from "v4-core/src/libraries/Hooks.sol";
import {TickMath} from "v4-core/src/libraries/TickMath.sol";
import {StateLibrary} from "v4-core/src/libraries/StateLibrary.sol";
import {Position} from "v4-core/src/libraries/Position.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "v4-core/src/types/PoolId.sol";
import {Currency} from "v4-core/src/types/Currency.sol";
import {ModifyLiquidityParams, SwapParams} from "v4-core/src/types/PoolOperation.sol";
import {ViseHook} from "../src/ViseHook.sol";
import {MockERC20} from "../src/mocks/MockERC20.sol";
import "../src/libraries/ViseTypes.sol";

/// @notice Shared fixture: a fresh PoolManager, an mWETH/mUSDC pool at ~3,000 with the Vise hook, and
///         deep in-range liquidity. `quoteIsCurrency1()` picks which side of the pair USDC sorts on,
///         so every test runs in both orientations.
abstract contract ViseBase is Test {
    using PoolIdLibrary for PoolKey;
    using StateLibrary for IPoolManager;

    int24 internal constant SPACING = 10;
    int24 internal constant WIDTH = 20;
    uint32 internal constant TWAP_WINDOW = 30;
    uint32 internal constant MIN_DURATION = 120;
    uint32 internal constant MAX_DURATION = 86_400;
    uint256 internal constant MIN_PREMIUM = 1e6; // 1 mUSDC
    uint256 internal constant MIN_NOTIONAL = 100e6; // 100 mUSDC

    IPoolManager internal manager;
    PoolSwapTest internal swapRouter;
    PoolModifyLiquidityTest internal liquidityRouter;
    ViseHook internal hook;
    MockERC20 internal weth;
    MockERC20 internal usdc;
    PoolKey internal key;
    PoolId internal id;

    /// @dev Spot tick at initialization: ~3,000 mUSDC per mWETH in either orientation.
    int24 internal T0;

    address internal guardian = makeAddr("guardian");
    address internal treasury = makeAddr("treasury");
    address internal lp = makeAddr("lp");
    address internal buyer = makeAddr("buyer");
    address internal keeper = makeAddr("keeper");

    function quoteIsCurrency1() internal pure virtual returns (bool);

    function setUp() public virtual {
        vm.warp(1_800_000_000);
        manager = IPoolManager(address(new PoolManager(address(this))));
        swapRouter = new PoolSwapTest(manager);
        liquidityRouter = new PoolModifyLiquidityTest(manager);

        address low = address(0x1000000000000000000000000000000000000001);
        address high = address(0x2000000000000000000000000000000000000002);
        (address wethAt, address usdcAt) = quoteIsCurrency1() ? (low, high) : (high, low);
        deployCodeTo("MockERC20.sol:MockERC20", abi.encode("Mock Wrapped Ether", "mWETH", uint8(18)), wethAt);
        deployCodeTo("MockERC20.sol:MockERC20", abi.encode("Mock USD Coin", "mUSDC", uint8(6)), usdcAt);
        weth = MockERC20(wethAt);
        usdc = MockERC20(usdcAt);

        address hookAt = address(
            uint160(0x4444000000000000000000000000000000000000) | Hooks.AFTER_INITIALIZE_FLAG | Hooks.AFTER_SWAP_FLAG
        );
        deployCodeTo("ViseHook.sol:ViseHook", abi.encode(manager, guardian, treasury), hookAt);
        hook = ViseHook(hookAt);

        key = PoolKey({
            currency0: Currency.wrap(low),
            currency1: Currency.wrap(high),
            fee: 500,
            tickSpacing: SPACING,
            hooks: IHooks(hookAt)
        });
        id = key.toId();

        vm.prank(guardian);
        hook.allowPool(key, _params());

        T0 = quoteIsCurrency1() ? int24(-196_260) : int24(196_260);
        manager.initialize(key, TickMath.getSqrtPriceAtTick(T0));

        // Deep base liquidity so swaps move the tick smoothly.
        weth.mint(address(this), 1_000_000e18);
        usdc.mint(address(this), 3_000_000_000e6);
        weth.approve(address(liquidityRouter), type(uint256).max);
        usdc.approve(address(liquidityRouter), type(uint256).max);
        weth.approve(address(swapRouter), type(uint256).max);
        usdc.approve(address(swapRouter), type(uint256).max);
        liquidityRouter.modifyLiquidity(
            key,
            ModifyLiquidityParams({
                tickLower: T0 - 6000,
                tickUpper: T0 + 6000,
                liquidityDelta: 5e18,
                salt: bytes32(0)
            }),
            ""
        );

        _fund(lp);
        _fund(buyer);
    }

    function _params() internal view returns (PoolParams memory) {
        return PoolParams({
            quoteCurrency: Currency.wrap(address(usdc)),
            twapWindow: TWAP_WINDOW,
            minDuration: MIN_DURATION,
            maxDuration: MAX_DURATION,
            minSigmaX18: 0.4e18,
            minPremiumQuote: MIN_PREMIUM,
            minSlotNotionalQuote: MIN_NOTIONAL
        });
    }

    function _fund(address who) internal {
        weth.mint(who, 1_000e18);
        usdc.mint(who, 10_000_000e6);
        vm.startPrank(who);
        weth.approve(address(hook), type(uint256).max);
        usdc.approve(address(hook), type(uint256).max);
        vm.stopPrank();
    }

    // --- Orientation helpers ---------------------------------------------------------------------

    function _base() internal view returns (Currency) {
        return Currency.wrap(address(weth));
    }

    function _quote() internal view returns (Currency) {
        return Currency.wrap(address(usdc));
    }

    /// @dev A range `offset` ticks above spot in price terms. Holds base only: a Call slot.
    function _callRange(int24 offset) internal view returns (int24 tickLower, int24 tickUpper) {
        if (quoteIsCurrency1()) return (T0 + offset, T0 + offset + WIDTH);
        return (T0 - offset - WIDTH, T0 - offset);
    }

    /// @dev A range `offset` ticks below spot in price terms. Holds quote only: a Put slot.
    function _putRange(int24 offset) internal view returns (int24 tickLower, int24 tickUpper) {
        if (quoteIsCurrency1()) return (T0 - offset - WIDTH, T0 - offset);
        return (T0 + offset, T0 + offset + WIDTH);
    }

    /// @dev Converts "ticks above the initial price" into this pool's tick.
    function _priceTick(int24 ticksAboveStart) internal view returns (int24) {
        return quoteIsCurrency1() ? T0 + ticksAboveStart : T0 - ticksAboveStart;
    }

    function _depositCall(int24 offset, uint256 amountWeth) internal returns (uint256 slotId) {
        (int24 tickLower, int24 tickUpper) = _callRange(offset);
        vm.prank(lp);
        slotId = hook.depositOORLiquidity(key, tickLower, tickUpper, amountWeth);
    }

    function _depositPut(int24 offset, uint256 amountUsdc) internal returns (uint256 slotId) {
        (int24 tickLower, int24 tickUpper) = _putRange(offset);
        vm.prank(lp);
        slotId = hook.depositOORLiquidity(key, tickLower, tickUpper, amountUsdc);
    }

    function _buy(uint256 slotId, uint32 duration, bool settleInQuote) internal returns (uint256 optionId) {
        vm.prank(buyer);
        optionId = hook.buyOption(slotId, duration, bytes32(uint256(0xE45)), type(uint256).max, settleInQuote);
    }

    /// @dev Swaps until the pool price sits `ticksAboveStart` ticks above the initial price.
    function _movePriceTo(int24 ticksAboveStart) internal {
        int24 target = _priceTick(ticksAboveStart);
        (uint160 sqrtPriceX96,,,) = manager.getSlot0(id);
        uint160 limit = TickMath.getSqrtPriceAtTick(target);
        if (limit == sqrtPriceX96) return;
        bool zeroForOne = limit < sqrtPriceX96;
        swapRouter.swap(
            key,
            SwapParams({zeroForOne: zeroForOne, amountSpecified: -int256(1e30), sqrtPriceLimitX96: limit}),
            PoolSwapTest.TestSettings({takeClaims: false, settleUsingBurn: false}),
            ""
        );
    }

    /// @dev `block.timestamp` is cached by the via-IR optimizer inside one test function, so tests
    ///      read the clock through the cheatcode after warping.
    function _now() internal view returns (uint256) {
        return vm.getBlockTimestamp();
    }

    function _skip(uint256 secs) internal {
        vm.warp(vm.getBlockTimestamp() + secs);
    }

    function _spotTick() internal view returns (int24 tick) {
        (, tick,,) = manager.getSlot0(id);
    }

    function _positionLiquidity(uint256 slotId) internal view returns (uint128) {
        (,, int24 tickLower, int24 tickUpper,,,,,) = hook.slots(slotId);
        bytes32 positionKey = Position.calculatePositionKey(address(hook), tickLower, tickUpper, bytes32(slotId));
        return manager.getPositionLiquidity(id, positionKey);
    }

    function _claims(Currency currency) internal view returns (uint256) {
        return manager.balanceOf(address(hook), currency.toId());
    }

    function _oracleFingerprint() internal view returns (bytes32) {
        (uint16 index, uint16 cardinality, int24 lastTick, uint32 lastTimestamp, int56 cumulative_, uint112 variance) =
            hook.poolOracles(id);
        bytes memory packed = abi.encode(index, cardinality, lastTick, lastTimestamp, cumulative_, variance);
        for (uint256 i; i < 32; ++i) {
            (uint32 ts, int56 cumulative, bool initialized) = hook.observations(id, i);
            packed = abi.encode(packed, ts, cumulative, initialized);
        }
        return keccak256(packed);
    }
}
