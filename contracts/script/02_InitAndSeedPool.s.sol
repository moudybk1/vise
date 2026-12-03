// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {IHooks} from "v4-core/src/interfaces/IHooks.sol";
import {PoolModifyLiquidityTest} from "v4-core/src/test/PoolModifyLiquidityTest.sol";
import {TickMath} from "v4-core/src/libraries/TickMath.sol";
import {PoolKey} from "v4-core/src/types/PoolKey.sol";
import {PoolId, PoolIdLibrary} from "v4-core/src/types/PoolId.sol";
import {Currency} from "v4-core/src/types/Currency.sol";
import {ModifyLiquidityParams} from "v4-core/src/types/PoolOperation.sol";
import {ViseHook} from "../src/ViseHook.sol";
import {MockERC20} from "../src/mocks/MockERC20.sol";
import {PoolParams} from "../src/libraries/ViseTypes.sol";

/// @notice Allowlists and initializes the mWETH / mUSDC pool at ~3,000, adds in-range AMM liquidity,
///         deposits four out-of-range slots (two Calls, two Puts), and writes the addresses the apps
///         need to `deployments/<chainId>.env`. Run it as the guardian set in `01_MineAndDeploy`.
///
///   forge script script/02_InitAndSeedPool.s.sol --rpc-url $RPC_URL --private-key $DEPLOYER_PRIVATE_KEY --broadcast
contract InitAndSeedPool is Script {
    using PoolIdLibrary for PoolKey;

    uint24 internal constant FEE = 500; // 0.05%
    int24 internal constant SPACING = 10;
    int24 internal constant HALF_SLOT_WIDTH = 10; // each slot spans 20 ticks around its strike

    IPoolManager internal manager;
    ViseHook internal hook;
    MockERC20 internal weth;
    MockERC20 internal usdc;
    PoolKey internal key;
    bool internal quoteIsCurrency1;
    int24 internal spot;

    function run() external {
        string memory prefix = string.concat("deployments/", vm.toString(block.chainid));
        string memory json = vm.readFile(string.concat(prefix, ".json"));
        manager = IPoolManager(vm.parseJsonAddress(json, ".poolManager"));
        hook = ViseHook(vm.parseJsonAddress(json, ".hook"));
        weth = MockERC20(vm.parseJsonAddress(json, ".baseToken"));
        usdc = MockERC20(vm.parseJsonAddress(json, ".quoteToken"));
        address swapRouter = vm.parseJsonAddress(json, ".swapRouter");
        PoolModifyLiquidityTest liquidityRouter = PoolModifyLiquidityTest(vm.parseJsonAddress(json, ".liquidityRouter"));

        quoteIsCurrency1 = address(weth) < address(usdc);
        key = PoolKey({
            currency0: Currency.wrap(quoteIsCurrency1 ? address(weth) : address(usdc)),
            currency1: Currency.wrap(quoteIsCurrency1 ? address(usdc) : address(weth)),
            fee: FEE,
            tickSpacing: SPACING,
            hooks: IHooks(address(hook))
        });
        // 1.0001^196260 = 3.33e8 raw units, which is 2,999 mUSDC (6 decimals) per mWETH (18 decimals).
        spot = quoteIsCurrency1 ? int24(-196_260) : int24(196_260);

        vm.startBroadcast();

        hook.allowPool(
            key,
            PoolParams({
                quoteCurrency: Currency.wrap(address(usdc)),
                twapWindow: 30, // seconds; the demo setting from the blueprint (300 on mainnet)
                minDuration: 120, // the two-minute option used in the demo
                maxDuration: 86_400, // 0DTE: one day at most
                minSigmaX18: 0.4e18, // 40% annualized volatility floor
                minPremiumQuote: 1e6, // 1 mUSDC
                minSlotNotionalQuote: 100e6 // 100 mUSDC
            })
        );
        manager.initialize(key, TickMath.getSqrtPriceAtTick(spot));

        weth.mint(msg.sender, 1_000e18);
        usdc.mint(msg.sender, 3_000_000e6);
        weth.approve(address(liquidityRouter), type(uint256).max);
        usdc.approve(address(liquidityRouter), type(uint256).max);
        weth.approve(address(hook), type(uint256).max);
        usdc.approve(address(hook), type(uint256).max);

        // In-range AMM liquidity: ~473 mWETH and ~1.42M mUSDC across +/-6,000 ticks.
        liquidityRouter.modifyLiquidity(
            key,
            ModifyLiquidityParams({tickLower: spot - 6000, tickUpper: spot + 6000, liquidityDelta: 1e17, salt: 0}),
            ""
        );

        // Four out-of-range slots. Offsets are ticks above spot in price terms (1 tick = 0.01%).
        _deposit(50, 2e18); //      Call, strike ~3,014: 2 mWETH
        _deposit(330, 1e18); //     Call, strike ~3,100: 1 mWETH
        _deposit(-50, 6_000e6); //  Put,  strike ~2,984: 6,000 mUSDC
        _deposit(-340, 3_000e6); // Put,  strike ~2,899: 3,000 mUSDC

        vm.stopBroadcast();

        string memory env = string.concat(
            "CHAIN_ID=", vm.toString(block.chainid),
            "\nPOOL_MANAGER_ADDRESS=", vm.toString(address(manager)),
            "\nVISE_HOOK_ADDRESS=", vm.toString(address(hook)),
            "\nVISE_POOL_ID=", vm.toString(PoolId.unwrap(key.toId()))
        );
        env = string.concat(
            env,
            "\nBASE_TOKEN_ADDRESS=", vm.toString(address(weth)),
            "\nQUOTE_TOKEN_ADDRESS=", vm.toString(address(usdc)),
            "\nSWAP_ROUTER_ADDRESS=", vm.toString(swapRouter),
            "\nDEPLOY_BLOCK=", vm.toString(vm.parseJsonUint(json, ".deployBlock")),
            "\n"
        );
        vm.writeFile(string.concat(prefix, ".env"), env);
        console2.log("Pool initialized. Copy these lines into the repository's .env:");
        console2.log(env);
    }

    /// @dev Deposits a single-sided slot centred `ticksAboveSpot` away from spot in price terms.
    ///      Above spot the slot holds mWETH (a Call); below spot it holds mUSDC (a Put).
    function _deposit(int24 ticksAboveSpot, uint256 amount) internal {
        int24 centre = quoteIsCurrency1 ? spot + ticksAboveSpot : spot - ticksAboveSpot;
        hook.depositOORLiquidity(key, centre - HALF_SLOT_WIDTH, centre + HALF_SLOT_WIDTH, amount);
    }
}
