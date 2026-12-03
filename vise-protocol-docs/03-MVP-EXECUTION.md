# 03 — 48-Hour Hackathon MVP Execution Blueprint

**Target Event:** ETHGlobal Agentic Markets  
**Target Tracks:** Uniswap Foundation ($3,000 + Finalist) + ENS v2 ($5,000) + ETHGlobal Top 10 Finalist  
**Target Network:** Ethereum Sepolia (Mandatory for live ENSv2 + Uniswap v4 Sepolia `PoolManager`)

---

## 1. Monorepo Directory Layout

```text
vise/
├── contracts/                        # Foundry workspace (Solidity 0.8.26)
│   ├── foundry.toml
│   ├── src/
│   │   ├── ViseHook.sol              # Core 2-flag Uniswap v4 Hook + ERC-6909 engine
│   │   ├── libraries/
│   │   │   ├── ViseTypes.sol         # Structs, enums, custom errors, events
│   │   │   ├── ViseOracle.sol        # Ring-buffer TWAP + EWMA realized volatility
│   │   │   └── VisePricing.sol       # Fixed-point Brenner-Subrahmanyam pricer
│   │   └── mocks/
│   │       └── MockERC20.sol         # mWETH (18 dec) & mUSDC (6 dec) for Sepolia demo
│   ├── script/
│   │   ├── 01_MineAndDeploy.s.sol    # HookMiner CREATE2 salt mining + ViseHook deploy
│   │   └── 02_InitAndSeedPool.s.sol  # Pool init + active AMM liquidity + 4 OOR slots
│   └── test/
│       ├── ViseHook.t.sol            # Unit tests (OTM, ITM, ENSIP-31 auto-swap, guards)
│       └── ViseInvariant.t.sol       # 10,000-run stateful fuzz invariant suite
├── packages/
│   ├── sdk/                          # Shared viem ABIs, ENSv2 resolver, quote client
│   └── mcp-server/                   # @vise-protocol/mcp-server (stdio + SSE)
├── apps/
│   ├── agent/                        # Autonomous Hedger Agent + Settlement Keeper Bot
│   └── web/                          # Next.js 15 dark-mode terminal + Lean RPC API routes
├── docs/                             # Full specification package (this archive)
├── FEEDBACK.md                       # Mandatory Uniswap Foundation technical feedback
└── README.md                         # Architecture + exact contract line-number verification table
```

---

## 2. Strict MoSCoW Cut-Line (48-Hour Discipline)

### Must Ship (100% Live on Sepolia)
1. `ViseHook.sol` deployed via deterministic `CREATE2` (`HookMiner`) on Sepolia with only 2 flags (`afterInitialize`, `afterSwap`).
2. Active `mWETH/mUSDC` Uniswap v4 pool seeded with base active liquidity + 4 out-of-range Vise slots (2 Calls above spot, 2 Puts below spot).
3. Full proven onchain lifecycle on Sepolia:
   - LP calls `depositOORLiquidity()` -> slot appears on Live Tick Histogram.
   - Autonomous Hedger Agent resolves `eth-usdc.pools.vise.eth` & `macro-01.agents.vise.eth` from ENSv2 Sepolia (zero hardcoded contract addresses).
   - Agent calls `buyOption()` paying fixed USDC premium -> collateral clamped into ERC-6909 -> LP receives 94% upfront USDC instantly.
   - "Simulate Macro Shock" executes a large pool swap pushing TWAP past strike.
   - Settlement Keeper triggers `settleOption()` -> Agent receives ITM payoff in USDC (per ENSIP-31 auto-swap without polluting oracle), LP keeps strike value + premium, Keeper receives 2% USDC bounty.
4. Working `@vise-protocol/mcp-server` tested with an LLM agent loop.
5. Minimalist dark-mode Next.js terminal deployed live on Vercel (mandatory for ENSv2 judging).

### Explicitly Cut for Hackathon (Deferred to V2)
- PostgreSQL / TimescaleDB / Redis / Ponder indexer (replaced by **Lean Mode**: Next.js API Routes + `viem` direct RPC/Multicall + 5s in-memory cache).
- Secondary ERC-721 transferability of active option contracts.
- Pooled multi-LP ERC-4626 tranches per tick (MVP keeps 1 `slotId` = 1 LP for bulletproof accounting).
- Cross-chain CCIP-Read resolution (Sepolia native ENSv2 directly).

---

## 3. Hour-by-Hour Build Plan

| Window | Phase | Concrete Tasks | Verification Gate |
| :--- | :--- | :--- | :--- |
| **H00 – H03** | **Workspace & Setup** | Init Foundry + pnpm monorepo, install `v4-core`/`v4-periphery`/`solady`, fund 3 Sepolia wallets (Deployer/LP, Agent, Keeper), register `vise.eth` on Sepolia ENSv2. | `forge build` compiles cleanly; all 3 wallets funded `>= 0.3 Sepolia ETH`. |
| **H03 – H14** | **Core Smart Contracts** | Implement `ViseTypes.sol`, `ViseOracle.sol` (TWAP + EWMA + anti-pollution guard), `VisePricing.sol`, and `ViseHook.sol` (ERC-6909 clamp/settle/withdraw + quoteCurrency). Write `ViseHook.t.sol` & `ViseInvariant.t.sol`. | `forge test -vvv` 100% green across OTM, ITM, ENSIP-31 swap, OTM in-range fallback, and lock revert tests. |
| **H14 – H18** | **Sepolia Deploy & Seed** | Run `01_MineAndDeploy.s.sol` (CREATE2 salt mining for 2-flag address) and `02_InitAndSeedPool.s.sol`. Verify contracts on Sepolia Etherscan. | Pool live on Sepolia; 4 OOR slots minted; contract source verified on Etherscan. |
| **H18 – H24** | **ENSv2 & SDK** | Configure ENSv2 Sepolia subnames (`eth-usdc.pools.vise.eth`, `macro-01.agents.vise.eth`) with ENSIP-25/26/28/31 records + Enhanced Access Control delegation. Build `packages/sdk`. | SDK resolves hook address, poolId, spending cap, and USDC payout preference live from Sepolia. |
| **H24 – H32** | **MCP Server & Agents** | Build `packages/mcp-server` (4 tools) and `apps/agent` (Hedger Agent watching volatility triggers + Settlement Keeper polling expiry every 6s). | One full autonomous cycle (Discover -> Quote -> Buy -> Shock -> Settle) completes unattended on Sepolia. |
| **H32 – H42** | **Minimalist Web Terminal** | Build `apps/web` (Next.js 15 + Tailwind + Wagmi/Viem + Recharts): Live Tick Histogram (Slate Active vs. Amber Clamped), LP Yield Comparison widget, Live Agent Execution Log, and Judge Controls (Deposit OOR / Trigger Agent Hedge / Simulate Macro Shock / Settle). | Live Vercel URL usable end-to-end by any judge wallet on Sepolia with zero console errors. |
| **H42 – H48** | **Bounty Polish & Video** | Finalize `FEEDBACK.md`, submit Uniswap Developer Feedback Form, populate README line-number verification table, record crisp 3-minute demo video, verify ETHGlobal submission. | All sponsor qualification requirements audited and checked off. |

---

## 4. Mandatory Sponsor Compliance Checklist

### Uniswap Foundation ($3,000 + Finalist Track)
- [ ] Public, open-source GitHub repository with MIT license.
- [ ] `README.md` contains a **"Uniswap v4 Integration Verification Table"** linking exact file paths and line numbers for:
  - `getHookPermissions()` (2 flags)
  - `_afterInitialize()` & `_afterSwap()` (with anti-pollution guard)
  - `poolManager.unlock()` / `unlockCallback()`
  - `poolManager.modifyLiquidity()` (OOR deposit & clamp)
  - `poolManager.mint()` & `poolManager.burn()` (ERC-6909 internal accounting)
  - `poolManager.swap()` (ENSIP-31 internal ITM quote settlement)
- [ ] Root-level `FEEDBACK.md` containing high-signal developer experience feedback (specific friction points, code snippets, concrete suggestions for `v4-core` / `HookMiner` / ERC-6909 ergonomics).
- [ ] Completed **Uniswap Developer Feedback Form** (`https://developers.uniswap.org/hackathon-feedback`) including the direct GitHub URL to `FEEDBACK.md`.

### ENS ($5,000 — Best Integration of AI Agents with ENSv2)
- [ ] Working live demo URL deployed on Vercel (video-only submissions are disqualified).
- [ ] Real ENSv2 names registered on Sepolia (or Mainnet for bonus points) and resolved live without hardcoded addresses.
- [ ] Clear functional necessity demonstrated: pool discovery (`*.pools.vise.eth`), agent risk cap enforcement (ENSIP-26), account consent verification (ENSIP-28), payout routing (ENSIP-31), and Enhanced Access Control delegation.

---

## 5. 3-Minute Demo Video Script (Judge-Optimized)

- **0:00 – 0:25 | The Problem & Vise Thesis:** Show the capital leak cleanly—concentrated liquidity AMMs leave massive out-of-range liquidity earning 0% APR, while autonomous trading agents lack fixed-cost onchain 0DTE hedges. Introduce **Vise**: clamps idle Uniswap v4 ticks via ERC-6909 into native 0DTE options.
- **0:25 – 1:05 | Live ENSv2 Discovery & LP Deposit:** Show an LP depositing 1 mWETH into an OOR Call tick (`$3,100`) on Sepolia via the Vise terminal. Show `macro-01.agents.vise.eth` resolving `eth-usdc.pools.vise.eth` live on Sepolia—highlighting ENSIP-26 (`maxPremiumUsd`) and ENSIP-31 (`USDC` payout preference).
- **1:05 – 1:50 | Autonomous 0DTE Purchase & ERC-6909 Clamp:** Trigger a volatility alert. Show the Autonomous Hedger Agent invoking `@vise-protocol/mcp-server`, checking its ENSIP-26 spending cap, and signing `buyOption()` for a 2-minute 0DTE Call. Highlight the tick bar turning **Amber (Clamped)**, 94% USDC premium instantly credited to the LP, and the Sepolia Etherscan transaction proving ERC-6909 minting.
- **1:50 – 2:35 | Macro Price Shock & Automated ITM Settlement:** Click "Simulate Macro Shock" to execute a large pool swap pushing TWAP to `$3,350` (ITM). When the countdown hits zero, watch the Settlement Keeper execute `settleOption()`: Vise burns the ERC-6909 claim, auto-swaps intrinsic payoff into USDC (per ENSIP-31 without polluting the internal oracle), pays the Agent, preserves the LP's full `$3,100` strike value + upfront premium, and rewards the Keeper with its 2% USDC bounty.
- **2:35 – 3:00 | Backtest Proof & Vision:** Show a clean 30-day ETH/USDC historical backtest chart comparing Standard Passive LP APY vs. Vise LP APY, and close.
