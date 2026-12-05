# Feedback from building Vise

Notes from building a Uniswap v4 hook, a TypeScript SDK, an MCP server and a web terminal against the current toolchain. Versions: v4-periphery at `c6e4754`, v4-core at `59d3ecf`, Foundry with `via_ir`, viem 2, wagmi 3, Next.js 16.

## Uniswap v4

**What worked well**

- **ERC-6909 claims made the core idea small.** Taking a range off the curve and holding it until expiry is `modifyLiquidity` followed by `mint` inside one unlock. Settlement is `burn` and `take`. No custody contract of our own was needed.
- **`StateLibrary` and `extsload`.** The whole liquidity histogram (tick bitmap, net liquidity per tick) is read offchain from PoolManager storage. None of that code has to live in the hook.
- **Flash accounting.** Paying the buyer, swapping part of a payoff to the quote token and re-adding the rest of the range all net out inside a single `unlock`.
- **The hook cannot be re-entered by its own swap.** `Hooks.sol` skips a hook's callbacks when the hook itself is the caller (`noSelfCall`). Our in-the-money settlement swap therefore never feeds the TWAP it is settling against.

**What cost time**

1. **`BaseHook` is gone from v4-periphery's main branch.** Most tutorials and the docs' hook examples still import `v4-periphery/src/utils/BaseHook.sol`. At `c6e4754` there is no `src/utils/` hook base, and `HookMiner` lives only under `test/shared/`. We wrote a 55-line base with the two callbacks we use and mined the salt inline in the deploy script. A note in the docs saying where these went would have saved the search.
2. **`noSelfCall` is easy to miss.** It is the property our design depends on, and it is documented only as a modifier in the library. We had already written an explicit hookData guard before finding it; the guard stays as defence in depth. It deserves a paragraph in the hook documentation: "a hook's own PoolManager calls do not trigger its callbacks".
3. **Contract size.** A hook that holds positions, prices options, keeps an oracle and settles is close to EIP-170 immediately. `ViseHook` is 23,828 bytes, 748 under the limit, and only after dropping the eight unused callback stubs, moving the histogram offchain and enabling `via_ir`. Guidance on splitting a hook (what may live in a companion contract when the permission bits live in the hook's address) would help.
4. **Rounding on re-adding liquidity.** Removing liquidity `L` returns an amount rounded down; adding the same `L` back asks for an amount rounded up, which can be one wei more than the claims the hook holds. The fix is to re-derive liquidity from the held amount with `LiquidityAmounts`. This is the kind of thing an invariant test finds and a first draft does not.
5. **Measuring the hook's own swap cost.** There is no standard harness for "gas this hook adds to a swap". We swap on a hooked pool and on an identical plain pool and compare `vm.lastCallGas()` (now deprecated for `lastFrameGas`), with `isolate = true` so cold storage access is counted. The result, 21,740 gas, only means something because of those two settings.
6. **`via_ir` and `block.timestamp` in tests.** With the IR pipeline the optimizer caches `block.timestamp` inside one test function, so a test that warps and then reads the clock sees the old value. Reading through `vm.getBlockTimestamp()` fixes it. Any hook with expiries will hit this.
7. **Test routers on a testnet.** The demo's "move the price" control needs a plain swap router. We deploy our own copies of v4-core's `PoolSwapTest` and `PoolModifyLiquidityTest` alongside the hook. A documented, canonical minimal router per testnet would make hook demos easier to reproduce.

## ENS

- Reading the pool's and the agent's configuration from text records is a few lines with viem (`getEnsText`), and it makes the deployment discoverable by name instead of by a pasted address.
- **Sepolia's ENSv1 controllers no longer register names.** `ETHRegistrarController` at `0xfb3c…f968` and `0xFED6…5B72` both still have code, but neither is a controller of the base registrar any more. A v1 tutorial fails without saying why. Registration now goes through ENSv2's `ETHRegistrar` and is paid in the testnet's MockUSDC. We found the live path only by reading recent `NameRegistered` logs and the deployments page.
- **ENSv2 resolvers take the DNS-encoded name.** `PermissionedResolver.setText(bytes name, …)` replaces v1's `setText(bytes32 node, …)`, so code written against the v1 public resolver reverts. Reading needed no change: viem's `getEnsText` through the canonical Universal Resolver proxy resolves v2 names as they are.
- **Subnames without a registry.** Records for `eth-usdc.pools.vise.eth` sit by full name on `vise.eth`'s resolver, and the Universal Resolver serves them from the closest ancestor. That saved deploying and wiring two registries per level for names that only carry records.
- The specification cites several ENSIP numbers for agent records. We treated every record as a plain text record with the key the specification names, which is all a resolver needs.

## Model Context Protocol

- The specification asked for an SSE endpoint. The current SDK's transport for remote servers is Streamable HTTP, and in stateless mode (a fresh server and transport per request, JSON responses) it runs unchanged inside a Next.js route handler. That is what ships at `/api/mcp`.
- Returning unsigned calldata from every tool keeps keys out of the server entirely. The hedging agent in `apps/agent` is an ordinary MCP client that signs what the tools return.

## Web tooling

- **wagmi 3** renames several hooks (`useAccount` became `useConnection`, mutations moved under `.mutate`). The `mock` connector does not reconnect after a reload, which is worth knowing when testing against anvil.
- **Node 22.18+** runs TypeScript source directly, so the SDK, MCP server and agent have no build step. Workspace packages are symlinked, which matters: Node will not strip types from files that really live under `node_modules`.
- **anvil** needs `--block-time 1` for anything with an expiry. With automine a block is only mined when a transaction arrives, so chain time stands still in between and an expiry is not seen until the next one.
