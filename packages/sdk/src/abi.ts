import { parseAbi } from 'viem';

export { erc20Abi } from 'viem';
export { viseHookAbi } from './generated/viseHookAbi.ts';

/** The demo tokens (mWETH, mUSDC) have an open faucet. */
export const mintAbi = parseAbi(['function mint(address to, uint256 amount)']);

/** PoolManager raw storage reads, used for the tick histogram. */
export const poolManagerAbi = parseAbi(['function extsload(bytes32[] slots) view returns (bytes32[] values)']);

/** v4-core PoolSwapTest, the router behind the demo price shock. */
export const swapRouterAbi = parseAbi([
  'struct PoolKey { address currency0; address currency1; uint24 fee; int24 tickSpacing; address hooks; }',
  'struct SwapParams { bool zeroForOne; int256 amountSpecified; uint160 sqrtPriceLimitX96; }',
  'struct TestSettings { bool takeClaims; bool settleUsingBurn; }',
  'function swap(PoolKey key, SwapParams params, TestSettings testSettings, bytes hookData) payable returns (int256 delta)',
]);

/** ENSv2 PermissionedResolver write, for `npm run ens:records -- --write`. `name` is DNS-encoded. */
export const resolverAbi = parseAbi(['function setText(bytes name, string key, string value)']);
