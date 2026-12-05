# Vise

**Options from idle liquidity.** Vise is a Uniswap v4 hook that turns out-of-range concentrated liquidity into fully collateralized, fixed-premium options that expire within a day.

An LP's range that sits out of range earns no swap fees. Deposited through the hook, it becomes a *slot*. A buyer pays one upfront premium in the pool's quote token; the hook takes the range off the curve and holds it as ERC-6909 claims until expiry. Anyone can then settle the option against the hook's own time-weighted price. The payoff comes out of the range itself, so it can never exceed the collateral.

> **Status:** a testnet demo with mock tokens. The contracts are unaudited. Do not use them with real funds.

## Live on Sepolia

- **Site:** <https://vise-omega.vercel.app>. The terminal is at [`/terminal`](https://vise-omega.vercel.app/terminal), MCP at `https://vise-omega.vercel.app/api/mcp`.
- **ENS (ENSv2, Sepolia):** `eth-usdc.pools.vise.eth` carries the hook and pool, and `macro-01.agents.vise.eth` carries the agent's policy. The site reads the hook and pool from these names. Neither is set as an environment variable.
- **Contracts** (source verified on [Sourcify](https://repo.sourcify.dev/11155111/0x0290F5Acc71d66578072e54d089A39a0329FD040) and [Blockscout](https://eth-sepolia.blockscout.com/address/0x0290F5Acc71d66578072e54d089A39a0329FD040?tab=contract)): hook [`0x0290…D040`](https://sepolia.etherscan.io/address/0x0290F5Acc71d66578072e54d089A39a0329FD040), pool id `0x847bc591…dfc77c`, mWETH [`0xC3fF…09D7`](https://sepolia.etherscan.io/address/0xC3fFEFFc6F813eDED1dF40d7E83632f150da09D7), mUSDC [`0x7347…6152`](https://sepolia.etherscan.io/address/0x7347C9A7c74Aed9c67d7084210cb2FE31E676152). The full list is in [`contracts/deployments/11155111.env`](contracts/deployments/11155111.env).

The whole lifecycle, run on Sepolia on 2026-12-05:

| Step | Transaction |
| --- | --- |
| LP deposits an out-of-range Call slot (one of four seeded) | [`0x5d1c…6f6a`](https://sepolia.etherscan.io/tx/0x5d1ce44a8d046005395a2e895b216e694299c93ba73c2d3921d6204256036f6a) |
| `vise.eth` registered on ENSv2, then the records written | [`0x4dbb…7d8b`](https://sepolia.etherscan.io/tx/0x4dbb6fa89adf3da60599776f46330e1e496d65303e2bdd7b84df9962eb147d8b), [`0xb4ba…85d2`](https://sepolia.etherscan.io/tx/0xb4badd224abafd57a7e843b4e20f04dad4c63cf74671887fe6a3c397eb6e85d2) |
| The agent discovers and quotes over MCP, then buys option 1 (a 120 s Call at 3,013.94) for 1 mUSDC | [`0x7850…fd02`](https://sepolia.etherscan.io/tx/0x785045fe7ef01f661966e53267add6a5ae3ed71262751fa3f86f6884f253fd02) |
| A swap moves spot from 2,998.90 to 3,089.30 | [`0x280b…9441`](https://sepolia.etherscan.io/tx/0x280b34985d57fa0ac6db5812b2c79ab3d4ac3be9e8e0c0a5cfc77880d9499441) |
| The keeper settles option 1 in the money. The payoff is swapped to mUSDC and the keeper takes its bounty | [`0x4c4a…9e60`](https://sepolia.etherscan.io/tx/0x4c4a1fb6085dbe7f8c904b6effd69ea4e0b6b872b2eb5f1530b54af9feaf9e60) |
| The LP claims the 0.94 mUSDC premium, then the 1.95 mWETH of collateral the option released | [`0xa067…5534`](https://sepolia.etherscan.io/tx/0xa06732de58b2e8dec32ecaa090aed7d1f9d207cbe655c5630f3f178ff23f5534), [`0x2b52…6b61`](https://sepolia.etherscan.io/tx/0x2b528c6ff224bc4de3f63097a4c08c9b4a6b8f4319ca101eb8df16ac803e6b61) |
| The agent, with the hook and pool read only from ENS, buys option 2 | [`0xffec…091c`](https://sepolia.etherscan.io/tx/0xffecdd54014458a5f5227c202253d6fd1227cd2222a9ad025f844898a512091c) |
| Option 2 settles out of the money, and its range goes back on the curve | [`0x70ea…2798`](https://sepolia.etherscan.io/tx/0x70eac97023eba031b4ca9d3629777a65804023162a892034d214cd7e710a2798) |
| The live site's *Run the hedging agent once* buys option 3 after the ENS cap and `accounts.owned` checks | [`0x5531…0087`](https://sepolia.etherscan.io/tx/0x5531c2102e81df01b238b34f867f22e6e4c7eaa6fd90910f90545e2cf1e50087) |
| A +5% shock leaves no Call within reach; the site's upkeep deposits slot 5 from its keeper wallet | [`0xc7ff…38d0`](https://sepolia.etherscan.io/tx/0xc7ff874ba8c626cc30180cc4f6a9a23f362dab4e01686083685661ca7cea38d0), [`0xb681…df97`](https://sepolia.etherscan.io/tx/0xb681bdeb4381907bebd872784a04f678f22fbec3b592bf6b1d7737da14a6df97) |
| The agent buys option 4 on that slot, and the upkeep settles it a minute after expiry | [`0xcd52…fe21`](https://sepolia.etherscan.io/tx/0xcd521bad045fb48c0312f100026bb2d05b101b628df4e1ea7394833eecdffe21) |

## What is in this repository

| Path | What it is |
| --- | --- |
| [`contracts/`](contracts) | `ViseHook.sol`, its libraries, Foundry tests and the two deploy scripts |
| [`packages/sdk/`](packages/sdk) | TypeScript on viem: ABI, config, onchain reads, tick math, ENS records, hedge logic |
| [`packages/mcp-server/`](packages/mcp-server) | Model Context Protocol server with four tools, over stdio or Streamable HTTP |
| [`apps/web/`](apps/web) | Next.js site: the landing page, the terminal at `/terminal`, the REST API under `/api/v1` and MCP at `/api/mcp` |
| [`apps/agent/`](apps/agent) | The hedging agent, the settlement keeper and the ENS record script |
| [`vise-protocol-docs/`](vise-protocol-docs) | The protocol specification this was built from |
| [`Vise-Brand-Kit/`](Vise-Brand-Kit) | Logo, palette and type. [`DESIGN.md`](DESIGN.md) records how the site applies them |
| [`DEMO.md`](DEMO.md) | The demo video script and the submission notes |

There is no database and no indexer. Every number on the site is read from the chain when you ask for it.

## Requirements

- Node.js 22.18 or newer. The packages run as TypeScript source: there is no build step outside the web app.
- [Foundry](https://getfoundry.sh) (`forge`, `anvil`, `cast`) for the contracts.

```bash
git submodule update --init --recursive
```

```bash
npm install
```

## Run it locally

Three terminals. The first is a local chain that mines a block every second, so expiries arrive on time:

```bash
anvil --block-time 1
```

anvil prints ten funded test accounts. Use the first private key as the deployer and the second for the agent. In the second terminal, from `contracts/`:

```bash
forge script script/01_MineAndDeploy.s.sol --rpc-url http://127.0.0.1:8545 --private-key <first anvil key> --broadcast
```

```bash
forge script script/02_InitAndSeedPool.s.sol --rpc-url http://127.0.0.1:8545 --private-key <first anvil key> --broadcast
```

The first script mines a CREATE2 salt for the hook's address, then deploys the hook, a PoolManager, two mock tokens (mWETH, mUSDC) and the v4-core test routers. The second allowlists and initializes an mWETH / mUSDC pool near 3,000, adds in-range liquidity, deposits four slots (two Calls, two Puts) and writes the addresses to `contracts/deployments/31337.env`.

Back at the repository root, create `.env`:

```bash
cp .env.example .env
```

```bash
cat contracts/deployments/31337.env >> .env
```

When a name appears twice in `.env` the later line wins, so the appended values replace the empty ones above them. Set `RPC_URL=http://127.0.0.1:8545` and, if you want the agent, `AGENT_PRIVATE_KEY=<second anvil key>`. Start the site:

```bash
npm run dev
```

Open <http://localhost:3000/terminal>. On chain 31337 the wallet menu offers anvil's test accounts directly, so no browser wallet is needed.

Until `RPC_URL` and the hook and pool are set, `/terminal` shows a setup screen that names each missing variable. There is no simulated data anywhere.

## Deploy to Sepolia

You need a Sepolia RPC URL and a key holding a little Sepolia ETH. The Uniswap v4 PoolManager on Sepolia (`0xE03A1074c86CFeDd5C142C4F04F1a1536e203543`) is built into the script. From `contracts/`:

```bash
forge script script/01_MineAndDeploy.s.sol --rpc-url $RPC_URL --private-key $DEPLOYER_PRIVATE_KEY --broadcast --hardfork amsterdam
```

```bash
forge script script/02_InitAndSeedPool.s.sol --rpc-url $RPC_URL --private-key $DEPLOYER_PRIVATE_KEY --broadcast --hardfork amsterdam
```

`--hardfork amsterdam` makes forge simulate with the gas rules Sepolia now runs. Without it forge under-estimates the hook deployment (about 6M gas against the roughly 38M it needs) and the transaction runs out of gas.

The deployer becomes the guardian and the treasury unless `GUARDIAN` and `TREASURY` are set. The second script must be run by the guardian. Add `--verify --etherscan-api-key <key>` to either command to verify the sources.

Append `contracts/deployments/11155111.env` to the root `.env` as above, set `RPC_URL`, and start the site. For another chain, set `POOL_MANAGER_ADDRESS` to that chain's PoolManager before running the first script.

## Configuration

[`.env.example`](.env.example) lists every variable with a comment. One `.env` at the repository root configures the web app, the MCP server and the agent processes. The ones that matter first:

| Variable | Needed | Purpose |
| --- | --- | --- |
| `RPC_URL` | always | JSON-RPC endpoint. Stays on the server |
| `CHAIN_ID` | default `11155111` | Sepolia, or `31337` for anvil |
| `VISE_HOOK_ADDRESS`, `VISE_POOL_ID` | unless `ENS_POOL_NAME` resolves them | Written by the deploy script |
| `SWAP_ROUTER_ADDRESS` | for the price-shock control | Written by the deploy script |
| `DEPLOY_BLOCK` | recommended | Where the activity scan starts |
| `AGENT_PRIVATE_KEY` | for the agent | A funded **testnet** key |
| `ENS_POOL_NAME`, `ENS_AGENT_NAME` | optional | Names whose text records carry the deployment and the agent's policy |

Nothing is defaulted that would point at a real deployment, and no key is ever sent to the browser. `PUBLIC_RPC_URL` is the one value visitors can read.

## The terminal

`/terminal` is the whole lifecycle on one screen. A full pass takes a few minutes:

1. **Connect** a wallet and **mint** test tokens from *Testnet controls* (10 mWETH and 30,000 mUSDC).
2. **Pick a slot** in the histogram or the table. The premium is quoted by the contract for the duration you choose.
3. **Review quote**, then buy. The wallet signs an exact approval and `buyOption`. The slot's bars turn amber: the range has left the curve.
4. **Move the spot price** with one of the shock buttons. It is a real swap through the pool's test router, signed by your wallet. A clamped range turns emerald when it is in the money.
5. When the countdown ends, **settle**. Anyone can; the caller earns the 2% keeper bounty.
6. **Claim** premiums and released collateral from the wallet block, or **deposit** a new slot from the Deposit tab.

*Run the hedging agent once* makes the server's agent wallet discover a slot, check its ENS spending cap, and buy. It needs `AGENT_PRIVATE_KEY`, and the agent wallet needs mUSDC (there is a button for that) and gas.

Chart colours: Slate is liquidity on the curve (a Vise slot carries a light cap), Amber is a range clamped for an option, Emerald is a clamped range in the money.

## API

All routes are under `/api/v1` and return JSON. Errors are `{ "error": { "code", "message" } }` with a matching HTTP status.

| Route | Returns |
| --- | --- |
| `GET /pools` | The pool: ENS name, spot, TWAP, volatility, limits, slot counts |
| `GET /pools/:poolId/slots?type=CALL\|PUT&status=AVAILABLE\|LOCKED` | Slots, filtered |
| `POST /quote` `{ slotId, durationSeconds, buyerEns?, buyerAddress? }` | The onchain premium, its 94 / 4 / 2 split, the ENS spending-cap check, and unsigned approve and `buyOption` calldata |
| `GET /options/:optionId` | An option, its collateral, and what settling now would pay |
| `GET /agents/:ensName/positions` | An agent's ENS policy and its options |
| `GET /analytics/lp-yield/:poolId` | Premiums actually earned by LPs in this pool |
| `GET /accounts/:address` | Balances, allowances and claimable amounts for a wallet |
| `GET /snapshot` | Everything the terminal draws, in one read |
| `GET /ens` | The text records of the configured pool and agent names |
| `POST /demo/simulate-shock` `{ percent, account }` | Unsigned transactions for a swap that moves spot. Testnet only |
| `POST /demo/agent-hedge` `{ direction, durationSeconds }` | Runs the server's agent once and returns each step. Testnet only |

## MCP server

Four tools, as specified in [`vise-protocol-docs/05-API-MCP-SPEC.md`](vise-protocol-docs/05-API-MCP-SPEC.md):

| Tool | Does |
| --- | --- |
| `vise_discover_hedges` | Lists available Call or Put slots, nearest strike first |
| `vise_quote_option` | Quotes a slot for a duration and checks the buyer's ENS spending cap |
| `vise_build_buy_tx` | Returns unsigned approve and `buyOption` calldata, capped at a maximum premium |
| `vise_check_settlement` | Says whether an option has expired and what settling would pay |

Every tool returns unsigned calldata or read-only data. The server never holds a key.

Three ways to reach it:

- The deployed site: Streamable HTTP at `https://<your-site>/api/mcp`.
- Standalone HTTP: `npm run mcp:http` serves `POST /mcp` and `GET /health` on `MCP_PORT` (default 3333).
- stdio, for an agent that spawns it: `npm run mcp`, or in an MCP client's configuration:

```json
{
  "mcpServers": {
    "vise": { "command": "node", "args": ["/absolute/path/to/packages/mcp-server/src/index.ts"] }
  }
}
```

## Agent and keeper

```bash
npm run agent -- --once --direction PUT --duration 3600
```

The hedger is an MCP client. It calls `vise_discover_hedges`, `vise_quote_option`, checks the premium against the cap (the `agent.maxPremiumUsd` record on `ENS_AGENT_NAME`, else `AGENT_MAX_PREMIUM_USD`), calls `vise_build_buy_tx`, and signs the returned calldata with `AGENT_PRIVATE_KEY`. Without `--once` it watches the pool and buys when annualized volatility reaches `AGENT_VOL_TRIGGER` and it holds no live option. Set `MCP_URL` to drive a remote server; otherwise it runs one in-process.

```bash
npm run keeper
```

The keeper checks every six seconds and settles any expired option, collecting the bounty. `--once` makes a single pass.

The site keeps a testnet demo running without either process. Each time a terminal polls, the server checks two things, at most every 20 seconds, and works after the response has been sent. Options more than a minute past expiry are settled, which leaves the first minute's bounty to visitors. If either side has no open slot within 5% of spot, the server deposits a fresh one 1% out of the money and mints the mock tokens it needs. Without that, shocks and in-the-money settlements would leave nothing for the agent to buy. This upkeep signs with `KEEPER_PRIVATE_KEY`, or with `AGENT_PRIVATE_KEY` when no keeper key is set. It runs only while someone has the terminal open.

## ENS records

The pool and the agent are discoverable by name. With `ENS_POOL_NAME` set, the apps read the hook and pool from the name's text records and the two address variables become unnecessary.

| Name | Key | Value |
| --- | --- | --- |
| pool | `vise.hookAddress` | The hook contract |
| pool | `vise.poolId` | The Uniswap v4 pool id |
| pool | `vise.quoteCurrency` | The quote token |
| pool | `agent.mcp` | The MCP endpoint |
| agent | `agent.role` | `0dte-hedging-agent` |
| agent | `agent.maxPremiumUsd` | The most the agent may pay for one option |
| agent | `accounts.owned` | The wallets allowed to sign for it (CAIP-10) |
| agent | `payment.preference` | The token it wants to be paid in (CAIP-19) |

```bash
npm run ens:records
```

prints the exact values for your deployment. `-- --write` sets the ones that differ and signs with `ENS_OWNER_PRIVATE_KEY`.

On Sepolia the names live on ENSv2. `vise.eth` is registered through the ENSv2 `ETHRegistrar` with its own `PermissionedResolver` ([`0x82f2…3270`](https://sepolia.etherscan.io/address/0x82f24054e7109b200e42e9012735ed439c353270)). The two subnames have no registry of their own. Their records are stored by full name on that resolver, and the Universal Resolver serves them from it as the closest ancestor. ENSv2's `setText` takes the DNS-encoded name rather than the namehash, and the signing key needs `ROLE_SET_TEXT` on the resolver.

## Deploy the site

The site is a standard Next.js app. On Vercel: import the repository, set **Root Directory** to `apps/web`, leave the build settings at their defaults, and add the variables from `.env` under Environment Variables. `PUBLIC_APP_URL` should be the deployed origin. `AGENT_PRIVATE_KEY` is a hot key on a server: testnet only. To deploy from the CLI instead, run `vercel link`, set the root directory, then run `vercel deploy --prod` from the repository root. [`.vercelignore`](.vercelignore) keeps the local `.env`, and the deployer key in it, out of the upload.

```bash
npm run build
```

```bash
npm run start
```

run the production build anywhere else Node runs.

## How it works

### Uniswap v4 integration

| What | Where |
| --- | --- |
| Hook permissions: `afterInitialize` and `afterSwap` only | [`ViseHook.sol:87`](contracts/src/ViseHook.sol#L87) |
| `afterInitialize`: rejects pools the guardian has not allowlisted, seeds the oracle | [`ViseHook.sol:106`](contracts/src/ViseHook.sol#L106) |
| `afterSwap`: records the tick into the TWAP ring buffer and the volatility estimator | [`ViseHook.sol:122`](contracts/src/ViseHook.sol#L122) |
| `depositOORLiquidity`: the hook adds single-sided liquidity it owns, one position per slot (salt = slot id) | [`ViseHook.sol:208`](contracts/src/ViseHook.sol#L208) |
| `buyOption`: prices, takes the premium, then clamps | [`ViseHook.sol:293`](contracts/src/ViseHook.sol#L293) |
| Clamp: `modifyLiquidity` removes the range, `mint` turns it into ERC-6909 claims | [`ViseHook.sol:495`](contracts/src/ViseHook.sol#L495) |
| `settleOption`: reads the TWAP, computes the payoff, pays the keeper | [`ViseHook.sol:350`](contracts/src/ViseHook.sol#L350) |
| Settle: `burn` the claims, pay the buyer, re-add the rest to the curve or leave it claimable | [`ViseHook.sol:528`](contracts/src/ViseHook.sol#L528) |
| In-the-money Calls can be paid in quote: a `swap` through the pool, bounded to 100 ticks past the TWAP | [`ViseHook.sol:580`](contracts/src/ViseHook.sol#L580) |
| `unlockCallback`: the single entry for every PoolManager action | [`ViseHook.sol:463`](contracts/src/ViseHook.sol#L463) |
| TWAP ring buffer and EWMA variance | [`ViseOracle.sol`](contracts/src/libraries/ViseOracle.sol) |
| Premium and payoff formulas | [`VisePricing.sol`](contracts/src/libraries/VisePricing.sol) |
| Liquidity histogram, read with `extsload` | [`reads.ts`](packages/sdk/src/reads.ts) |

### Pricing and settlement

- **Premium** = `max(floor, notional × 0.398942 × σ × √τ × e^(−1.2 × m / (σ × √τ)))`. `notional` is the collateral valued in the quote token, `σ` the larger of the hook's realized-volatility estimate and the pool's floor, `τ` the duration in years, `m` the distance from spot to strike as a fraction of spot. It is split 94% to the LP, 4% to the protocol, 2% to the keeper.
- **Payoff** = `collateral × (1 − 1.0001^(−d))`, where `d` is how many ticks the TWAP finished past the strike in the buyer's favour. It is paid in the collateral token and is at most the collateral, for any price.
- **After settlement:** out of the money with spot still on the same side, the range goes back on the curve and the slot is available again. Otherwise the LP's part stays claimable and the slot is closed.
- The settlement price is the hook's TWAP over the pool's window (30 seconds on the test pool), never the last trade. The hook's own settlement swap is excluded from the oracle.

### Guardian

One address can allowlist pools, set their parameters once, pause **new** deposits and purchases, change the treasury, and hand over or renounce its role. It cannot move collateral, change a live option, or stop settlement, claims or withdrawals.

## Differences from the specification

The specification in `vise-protocol-docs/` describes a production system. This build is its lean, testnet form. Where they differ:

- **Two hook callbacks, not more.** Only `afterInitialize` and `afterSwap` are enabled, and pools must be allowlisted before they are initialized.
- **ERC-20 pairs only.** Native ETH pools are rejected by `allowPool`.
- **No database, indexer or WebSocket.** The API reads the chain directly and the terminal polls every three seconds. The specification's Postgres, Ponder and Redis layer is not built.
- **The liquidity histogram is computed offchain** from PoolManager storage (`extsload`), to keep the hook under the contract size limit.
- **`OracleUpdated` carries the spot tick and variance**, not the TWAP tick; the TWAP is a view call.
- **MCP runs over Streamable HTTP**, the current transport, not the SSE endpoint the specification names.
- **`simulate-shock` returns unsigned transactions** for the caller's wallet to sign. The server does not hold a key for it.
- **No backtest.** The yield endpoint and tab report premiums actually paid in the pool and nothing else. No annualized rate is shown.
- **The terminal buys with no ENS node.** The ENS spending policy is exercised by the agent path and the quote endpoint.
- **`agent.registry` is not set.** It would point at an ERC-8004 registry entry, which this project does not create.
- **Short options on the test pool cost the 1 mUSDC premium floor.** The brand kit's "24.50 mUSDC" is an illustration, not a quote.
- **npm workspaces** instead of pnpm.

## Security notes

Unaudited. What the design does, and where it stops:

- **No bad debt by construction.** The payoff formula is bounded by the collateral, and the collateral is held as ERC-6909 claims in the PoolManager from purchase to settlement.
- **Exits cannot be blocked.** Pausing covers deposits and purchases only. If a token transfer to a recipient fails, the amount is credited as a claim rather than reverting the settlement. If the settlement swap fails, the payoff is paid in the base token.
- **Oracle.** One observation per block that contains a swap, 32 observations deep. A swap and a settlement in the same block give the swapped price zero weight. Each step's tick move is capped for the volatility estimate. A 30 second window on a thin testnet pool is easy to move: on a real deployment the window, the liquidity and the buffer depth would all need to be larger.
- **Premium floor and volatility floor** stop options from being priced at zero when the pool has seen no trades.
- **`buyerEnsNode` is recorded, not verified.** Spending caps are enforced by the agent and the quote service, offchain, and fail closed: when a named buyer's records cannot be read, the purchase is refused. `maxPremium` is the onchain guard.
- **Reentrancy.** External entry points use a transient reentrancy guard, and `unlockCallback` only accepts a call the hook itself opened.
- **Tokens.** Standard ERC-20 only. Fee-on-transfer and rebasing tokens are not supported.
- **Static analysis.** `forge lint` reports 51 warnings in `src/`, reviewed by hand and left in place:

  | Lint | Count | Why it stands |
  | --- | --- | --- |
  | `unsafe-typecast` | 30 | Each cast is bounded by the math before it (tick ranges, `uint128` deltas, timestamps) |
  | `reentrancy-events`, `reentrancy-no-eth` | 9 | Events and one credit follow calls into the PoolManager; every entry point holds the reentrancy guard |
  | `unused-return` | 4 | The fee delta of `modifyLiquidity` and the amount returned by `settle()` are not needed |
  | `missing-zero-check` | 3 | Constructor arguments, and `setGuardian`, where the zero address is how the role is renounced |
  | `divide-before-multiply` | 2 | Oracle interpolation between two observations with a constant tick, where the division is exact, and the variance sample |
  | `block-timestamp` | 2 | Expiry is a timestamp by design |
  | `arbitrary-send-erc20` | 1 | The deposit callback pulls from the depositor, who is `msg.sender` of the deposit |

  None of this has had an independent review.

## Tests

```bash
cd contracts && forge test
```

```bash
npm test
```

```bash
npm run typecheck
```

87 Foundry tests: 42 lifecycle and edge-case tests, each run with the quote token as `currency0` and as `currency1`, one gas test, and six invariants per ordering (claim solvency, payoff and premium conservation, locked slots cannot be withdrawn, options only on out-of-range slots, settlement never moves the oracle). `FOUNDRY_PROFILE=deep forge test --match-contract ViseInvariant` runs the invariants 10,000 times. The SDK's tick math and the MCP server have `node --test` suites.

### Gas

| Measurement | Gas |
| --- | --- |
| Added to a public swap by the hook (`test_afterSwap_incrementalGas_firstSwapOfBlock`) | 21,740 |
| `depositOORLiquidity` | about 262,000 to 280,000 |
| `buyOption` | about 400,000 to 448,000 |
| `settleOption`, in the money | about 141,000 |
| `settleOption`, out of the money, range re-added | about 233,000 |
| `claimPremiums` | about 40,000 |

The first row is asserted by the test suite. The others are single transactions from a local anvil run, not benchmarks. `ViseHook` is 23,828 bytes, 748 under the EIP-170 limit.

## License

[MIT](LICENSE).
