// SPDX-License-Identifier: MIT
pragma solidity ^0.8.26;

import {Script, console2} from "forge-std/Script.sol";
import {PoolManager} from "v4-core/src/PoolManager.sol";
import {IPoolManager} from "v4-core/src/interfaces/IPoolManager.sol";
import {Hooks} from "v4-core/src/libraries/Hooks.sol";
import {PoolSwapTest} from "v4-core/src/test/PoolSwapTest.sol";
import {PoolModifyLiquidityTest} from "v4-core/src/test/PoolModifyLiquidityTest.sol";
import {ViseHook} from "../src/ViseHook.sol";
import {MockERC20} from "../src/mocks/MockERC20.sol";

/// @notice Mines a CREATE2 salt for the two-flag hook address, deploys ViseHook, the demo tokens
///         (mWETH, mUSDC) and the two v4-core test routers the demo uses, and records every address
///         in `deployments/<chainId>.json` for `02_InitAndSeedPool`.
///
///   forge script script/01_MineAndDeploy.s.sol --rpc-url $RPC_URL --private-key $DEPLOYER_PRIVATE_KEY --broadcast
///
/// Optional environment: POOL_MANAGER_ADDRESS, GUARDIAN, TREASURY (both default to the deployer).
contract MineAndDeploy is Script {
    /// @dev The deterministic deployment proxy `forge script` routes `new X{salt: ...}` through.
    address internal constant CREATE2_DEPLOYER = 0x4e59b44847b379578588920cA78FbF26c0B4956C;
    /// @dev Uniswap v4 PoolManager on Ethereum Sepolia (docs.uniswap.org/contracts/v4/deployments).
    address internal constant SEPOLIA_POOL_MANAGER = 0xE03A1074c86CFeDd5C142C4F04F1a1536e203543;

    function run() external {
        address deployer = msg.sender;
        address guardian = vm.envOr("GUARDIAN", deployer);
        address treasury = vm.envOr("TREASURY", deployer);
        address manager =
            vm.envOr("POOL_MANAGER_ADDRESS", block.chainid == 11155111 ? SEPOLIA_POOL_MANAGER : address(0));

        vm.startBroadcast();

        if (manager == address(0)) {
            require(block.chainid == 31337, "Set POOL_MANAGER_ADDRESS: no Uniswap v4 PoolManager known for this chain");
            manager = address(new PoolManager(deployer));
        }
        require(manager.code.length > 0, "POOL_MANAGER_ADDRESS has no code on this chain");

        // The hook's permissions live in the low 14 bits of its address: afterInitialize | afterSwap.
        uint160 flags = uint160(Hooks.AFTER_INITIALIZE_FLAG | Hooks.AFTER_SWAP_FLAG);
        bytes32 initCodeHash =
            keccak256(abi.encodePacked(type(ViseHook).creationCode, abi.encode(manager, guardian, treasury)));
        bytes32 salt;
        address predicted;
        for (uint256 i;; ++i) {
            salt = bytes32(i);
            predicted = address(
                uint160(uint256(keccak256(abi.encodePacked(bytes1(0xff), CREATE2_DEPLOYER, salt, initCodeHash))))
            );
            if (uint160(predicted) & Hooks.ALL_HOOK_MASK == flags && predicted.code.length == 0) break;
        }

        ViseHook hook = new ViseHook{salt: salt}(IPoolManager(manager), guardian, treasury);
        require(address(hook) == predicted, "Hook deployed to an unexpected address");

        MockERC20 weth = new MockERC20("Mock Wrapped Ether", "mWETH", 18);
        MockERC20 usdc = new MockERC20("Mock USD Coin", "mUSDC", 6);
        PoolSwapTest swapRouter = new PoolSwapTest(IPoolManager(manager));
        PoolModifyLiquidityTest liquidityRouter = new PoolModifyLiquidityTest(IPoolManager(manager));

        vm.stopBroadcast();

        string memory json = "deployment";
        vm.serializeAddress(json, "poolManager", manager);
        vm.serializeAddress(json, "hook", address(hook));
        vm.serializeAddress(json, "baseToken", address(weth));
        vm.serializeAddress(json, "quoteToken", address(usdc));
        vm.serializeAddress(json, "swapRouter", address(swapRouter));
        vm.serializeAddress(json, "liquidityRouter", address(liquidityRouter));
        vm.serializeAddress(json, "guardian", guardian);
        vm.serializeBytes32(json, "salt", salt);
        string memory path = string.concat("deployments/", vm.toString(block.chainid), ".json");
        vm.writeJson(vm.serializeUint(json, "deployBlock", block.number), path);

        console2.log("PoolManager ", manager);
        console2.log("ViseHook    ", address(hook));
        console2.log("mWETH       ", address(weth));
        console2.log("mUSDC       ", address(usdc));
        console2.log("Wrote", path);
    }
}
