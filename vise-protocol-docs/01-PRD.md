# 01 — Product Requirements Document (PRD)

**Project:** Vise (`vise.eth`)  
**Target Event:** ETHGlobal Agentic Markets (Uniswap Foundation + ENS v2 + Finalist Track)  
**Version:** 1.0 (Pre-Build Locked)

---

## 1. Problem Statement

### 1.1 Supply-Side Capital Decay (Liquidity Providers)
In concentrated liquidity AMMs (Uniswap v3/v4), market volatility frequently pushes spot price outside LP tick ranges. Between 50% and 80% of passive LP capital in volatile pairs spends extended windows **out-of-range (OOR)**—earning **0% swap fees** while remaining exposed to single-sided inventory risk. Economically, an out-of-range LP holding single-sided `WETH` above spot is already underwriting a **covered call**, and an LP holding single-sided `USDC` below spot is underwriting a **cash-secured put**—yet standard AMMs pay them zero upfront option premium.

### 1.2 Demand-Side Hedging Gap (Autonomous Agents)
Autonomous AI trading agents, yield vaults, and solver fleets operate under strict deterministic risk budgets and spending limits. Ahead of volatility catalysts (FOMC, CPI, token unlocks, onchain liquidation cascades), agents require short-dated **0DTE (1h–24h) tail-risk hedges** with:
- **Fixed, known upfront cost** (no unbounded streaming funding rates that break spending caps),
- **Machine-discoverable liquidity** (via ENSv2 & MCP without brittle hardcoded contract addresses),
- **Guaranteed atomic solvency and automated settlement** into their preferred payout asset.

Existing onchain options protocols either suffer from thin, isolated orderbooks (Derive/Aevo) or rely on perpetual streaming premia (Panoptic) whose final cost is unpredictable at execution time.

---

## 2. Target Personas & Jobs-to-be-Done (JTBD)

| Persona | Primary Objective | Current Friction | Vise Value Proposition |
| :--- | :--- | :--- | :--- |
| **Passive LP / ALM Curator** | Maximize realized APY on concentrated liquidity positions without constant manual rebalancing. | Idle OOR ticks earn 0% while remaining exposed to adverse selection when spot returns. | Deposits OOR ticks into `ViseHook` and earns **94% of upfront USDC option premiums** whenever ticks are clamped for 0DTE contracts. |
| **Autonomous Hedging Agent** | Protect directional, LP, or leveraged positions against short-term volatility spikes within a strict USD cap. | Fragmented options venues, high slippage, non-deterministic costs, manual UI dependency. | Resolves `*.pools.vise.eth` via ENSv2, quotes via MCP, pays a fixed USDC premium capped by ENSIP-26 limits, and receives automatic ITM payout in its ENSIP-31 preferred token. |
| **Settlement Keeper Bot** | Capture deterministic, risk-free onchain execution fees. | Complex cross-venue keeper logic with uncertain profitability. | Calls permissionless `settleOption()` post-expiry to collect a guaranteed **2% USDC keeper bounty** escrowed upfront. |

---

## 3. Product Scope & Functional Requirements

| ID | Feature | Detailed Functional Specification | Priority |
| :--- | :--- | :--- | :--- |
| **FR-01** | **Opt-In OOR LP Vaulting** | LPs deposit single-sided liquidity into a narrow tick interval `[tickLower, tickUpper]` via `ViseHook.depositOORLiquidity()`. The Hook holds the position directly inside `PoolManager` and assigns an incrementing `slotId`. | **P0** |
| **FR-02** | **Strict OOR Validation** | At both deposit (optional soft check) and option purchase (hard revert), `ViseHook` verifies the slot is 100% single-sided relative to `slot0.tick`: `currentTick < tickLower` for **CALL** (100% base asset) and `currentTick > tickUpper` for **PUT** (100% quote asset). | **P0** |
| **FR-03** | **Atomic ERC-6909 Clamping** | On `buyOption()`, `ViseHook` removes the slot's liquidity from the AMM curve via `modifyLiquidity(-L)` inside `unlockCallback` and mints internal **ERC-6909** claim balances in `PoolManager`, isolating collateral from public swaps with zero external ERC-20 transfers. | **P0** |
| **FR-04** | **Quote-Currency Premiums** | All premiums (Call and Put) are priced, paid, and split (`94% LP / 4% Treasury / 2% Keeper`) in the pool's designated `quoteCurrency` (USDC). | **P0** |
| **FR-05** | **Onchain Vol & TWAP Oracle** | `afterInitialize` seeds baseline volatility; `afterSwap` updates a packed ring-buffer TWAP and EWMA realized volatility estimator, skipping updates on internal ENSIP-31 settlement swaps. | **P0** |
| **FR-06** | **Deterministic Onchain Pricing** | `quotePremium(slotId, duration)` computes upfront premiums using moneyness-adjusted Brenner-Subrahmanyam fixed-point math (`Solady FixedPointMathLib`) floored by `minSigmaX18`. | **P0** |
| **FR-07** | **ENSv2 Identity, Policy & Routing** | Pools publish `hookAddress`, `poolId`, and MCP URLs under `*.pools.vise.eth`. Agents verify ownership (ENSIP-25/28), enforce `agent.maxPremiumUsd` (ENSIP-26), and route ITM payouts per `payment.preference` (ENSIP-31). | **P0** |
| **FR-08** | **Permissionless Auto-Settlement** | Once `block.timestamp >= expiry`, any address executes `settleOption(optionId)`. Computes ITM/OTM against internal TWAP, distributes payoffs, handles OTM re-seating or claimable fallback, and pays the 2% USDC keeper bounty. | **P0** |
| **FR-09** | **LP Principal Lock Guard** | `withdrawSlot(slotId)` reverts with `SlotLockedUntil(expiry)` while `slot.isLocked == true`. Earned USDC premiums remain claimable at any time via `claimPremiums()`. | **P0** |
| **FR-10** | **Autonomous Agent & MCP** | Ship `@vise-protocol/mcp-server` and a live Autonomous Hedger Agent + Settlement Keeper that execute the full end-to-end hedge lifecycle on Sepolia. | **P0** |
| **FR-11** | **Secondary Option Transfer** | Mint active options as transferable ERC-721 / ERC-6909 receipts so agents can resell hedges pre-expiry. | **P1 (V2)** |
| **FR-12** | **Pooled Multi-LP Tranches** | Aggregate multiple LPs at identical `[tickLower, tickUpper]` into fungible ERC-4626 tick shares. | **P2 (V2)** |

---

## 4. Non-Functional Requirements (NFRs)

| Category | Requirement | Target Threshold |
| :--- | :--- | :--- |
| **Gas Overhead** | Incremental gas added by `ViseHook.afterSwap` on public pool swaps. | `< 25,000 gas` (single packed storage slot update) |
| **Execution Gas** | End-to-end `buyOption()` execution including ERC-6909 clamping. | `< 280,000 gas` |
| **Solvency** | Protocol bad debt tolerance across all possible price paths (`0` to `infinity`). | **0% (100% mathematically collateralized)** |
| **API / MCP Latency** | Quote & slot discovery p95 response time. | `< 150 ms` |
| **Keeper SLA** | Time from `expiry` timestamp to onchain `settleOption()` inclusion. | `<= 2 blocks` (`~24s` Sepolia / `<= 4s` L2) |
| **Availability** | Live demo frontend & MCP endpoint uptime during ETHGlobal judging window. | `99.9%` (Vercel Edge + dual RPC failover) |

---

## 5. Edge Cases & Deterministic System Behavior

| Edge Case Scenario | Failure Mode if Unhandled | Deterministic Vise Resolution |
| :--- | :--- | :--- |
| **OTM at expiry, but spot drifted inside `[tickLower, tickUpper]`** | Calling `modifyLiquidity(+L)` with single-sided collateral reverts because in-range liquidity requires both tokens. | `settleOption()` checks `currentTick` against `[tickLower, tickUpper]`. If spot is inside the range (or crossed to the opposite side), it skips `modifyLiquidity(+L)` and credits 100% of the unlocked collateral to `claimableBalances[lpOwner][currency]` for instant withdrawal or re-ranging. |
| **Flash-loan price manipulation on expiry block** | Attacker manipulates `slot0.tick` in 1 block to force a false ITM settlement. | Settlement exclusively reads the **Ring-Buffer TWAP** across multiple blocks (`TWAP_WINDOW = 300s` prod / `30s` hackathon demo), making single-block manipulation economically infeasible. |
| **Zero swaps occur between purchase and expiry** | Stale TWAP accumulator causes divide-by-zero or outdated price. | Standard Uniswap cumulative tick extrapolation: `currentCumulative = lastCumulative + lastTick * (now - lastTimestamp)`. |
| **ENSIP-31 internal auto-swap triggers `afterSwap`** | Settlement swap distorts TWAP and EWMA volatility for subsequent options. | `ViseHook` tags internal swaps with `INTERNAL_SETTLEMENT_MAGIC` in `hookData`; `afterSwap` verifies `sender == address(this)` and exits immediately without mutating oracle state. |
| **Dust / Griefing lock attacks** | Attacker pays $0.01 to lock $10,000 LP liquidity or creates unprofitable settlements for keepers. | Enforces `MIN_SLOT_NOTIONAL` and `MIN_PREMIUM_QUOTE` (e.g., `>= 1 USDC` in testnet / `>= 5 USDC` mainnet) so keeper bounties always exceed L2/testnet gas costs. |
| **Buyer abandons expired option** | LP capital stays locked indefinitely. | Settlement is 100% permissionless with a guaranteed 2% USDC bounty escrowed in the contract; Keepers or the LP themselves settle immediately at `block.timestamp >= expiry`. |

---

## 6. Success Metrics & KPIs

### Hackathon Judging KPIs
- **100% Live Onchain Verification:** Every step (LP deposit, ENSv2 discovery, autonomous agent `buyOption`, ERC-6909 lock, price shock swap, Keeper `settleOption` with ENSIP-31 USDC payout) verifiable via Sepolia Etherscan transaction hashes.
- **Test Coverage:** `100%` passing Foundry unit tests + `10,000`-run stateful invariant fuzz suite covering solvency and payoff conservation.
- **Sponsor Compliance:** Complete `FEEDBACK.md` + submitted Uniswap Developer Feedback Form + live deployed Vercel demo resolving Sepolia ENSv2 records dynamically.

### Post-Hackathon Mainnet KPIs (First 90 Days)
- **OOR Liquidity Utilization Rate:** `>= 35%` of deposited OOR slots clamped weekly.
- **Additive LP Yield:** `+4% to +12%` annualized incremental USDC APY on idle ticks compared to passive Uniswap v4 LPs.
- **Agent Distribution:** `>= 25` active autonomous agents executing weekly hedges via `@vise-protocol/mcp-server`.
