# Vise — Protocol Documentation & Engineering Specification

**Clamp idle Uniswap v4 liquidity into native 0DTE options for autonomous agents.**

---

## 1. Executive Summary

**Vise** is a Uniswap v4 Hook and ENSv2-native derivatives primitive that transforms idle, out-of-range (OOR) concentrated liquidity into fully collateralized, fixed-expiry **0DTE (Zero Days to Expiration) options** designed for autonomous AI trading agents and DeFi treasuries.

In concentrated liquidity AMMs, a large fraction of Liquidity Provider (LP) capital sits outside the active price tick, earning **0% APR** while remaining economically short a covered call or cash-secured put against adverse selection (LVR). Vise corrects this asymmetry: when an LP's tick range sits out-of-range, Vise atomically clamps the collateral into Uniswap v4's internal **ERC-6909** accounting layer and underwrites fixed-premium 0DTE Call and Put contracts. LPs earn immediate upfront USDC yield on previously dead capital, while autonomous agents gain deterministic, fixed-cost, machine-discoverable tail-risk hedging without fragmented orderbooks.

---

## 2. Brand & Technical Identity

| Element | Specification |
| :--- | :--- |
| **Protocol Name** | **Vise** |
| **Root ENSv2 Namespace** | `vise.eth` |
| **Pool Discovery Nodes** | `eth-usdc.pools.vise.eth`, `wbtc-usdc.pools.vise.eth` |
| **Agent Fleet Nodes** | `macro-01.agents.vise.eth`, `keeper-01.agents.vise.eth` |
| **Core Smart Contracts** | `ViseHook.sol`, `ViseTypes.sol`, `ViseOracle.sol`, `VisePricing.sol` |
| **Packages** | `@vise-protocol/sdk`, `@vise-protocol/mcp-server` |
| **API / WebSocket** | `https://api.vise.exchange/v1`, `wss://ws.vise.exchange/v1` |
| **Design Language** | Monochrome dark-mode (`#0A0B0D` canvas, `#14161A` surface, `#262A32` 1px borders), tabular monospace numerals, crisp vector liquidity histograms (Slate = Active AMM ticks, Amber = Option-Clamped ticks, Emerald = ITM Settlement). |

---

## 3. Finalized Engineering Decisions (Pre-Build Locked)

All specifications in this archive incorporate four finalized architectural decisions locked prior to implementation:

1. **Minimal 2-Flag Hook Architecture (`afterInitialize` + `afterSwap`):** Because `ViseHook` holds LP positions directly inside `PoolManager` via `depositOORLiquidity()`, external callers cannot remove locked liquidity directly. Enforcing `if (slot.isLocked) revert` inside `withdrawSlot()` eliminates the need for `beforeRemoveLiquidity`, speeding up `HookMiner` salt generation and avoiding extra gas overhead on regular LPs.
2. **Dynamic Quote-Token Premium Standard (`quoteCurrency`):** All option premiums (both Call and Put) are paid, accounted, and split (`94% LP / 4% Protocol / 2% Keeper`) in `quoteCurrency` (USDC). Because Uniswap v4 sorts `currency0 < currency1` strictly by token address, `quoteCurrency` is stored dynamically per pool at initialization rather than hardcoding `currency1`.
3. **Oracle Anti-Pollution Guard on ENSIP-31 Auto-Swaps:** When an ITM Call option auto-swaps `buyerPayoff` into USDC inside `unlockCallback()` per the buyer's ENSIP-31 preference, `ViseHook` passes `INTERNAL_SETTLEMENT_MAGIC` in `hookData`. `afterSwap()` checks `sender == address(this)` + magic bytes and skips TWAP/EWMA updates so internal settlements never distort the volatility oracle.
4. **Dual-Mode Infrastructure (Lean 48h MVP vs. Production Mainnet):** The 48-hour ETHGlobal MVP uses a lean stack (**Next.js App Router + `viem` direct RPC/Multicall + short TTL caching**) for zero indexer lag and maximum demo stability, while the full production stack (**Ponder + PostgreSQL/TimescaleDB + Redis**) is documented for post-hackathon mainnet scaling.

---

## 4. Document Index

| File | Scope |
| :--- | :--- |
| `01-PRD.md` | Product Requirements Document: problem statement, personas, functional & non-functional requirements, edge cases, KPIs. |
| `02-BLUEPRINT.md` | Complete System & Smart Contract Blueprint: Solidity structs, ERC-6909 lock/unlock mechanics, exact payoff math, pricing engine, ENSv2 schemas. |
| `03-MVP-EXECUTION.md` | 48-Hour ETHGlobal Hackathon Blueprint: monorepo layout, MoSCoW cut-line, hour-by-hour build plan, sponsor compliance checklist, 3-minute demo script, `FEEDBACK.md` guide. |
| `04-USERFLOW.md` | End-to-End User Flows, ASCII sequence diagrams, error/fallback flows, and Option/Slot state machines. |
| `05-API-MCP-SPEC.md` | REST API contracts, WebSocket channels, ENSv2 record specs (ENSIP-25/26/28/31), and `@vise-protocol/mcp-server` tool definitions. |
| `06-DATABASE-INDEXING.md` | Lean Hackathon RPC data layer + Production PostgreSQL/TimescaleDB schema, Redis keys, and Ponder event indexer mappings. |
| `07-SECURITY.md` | DeFi & Agentic Threat Matrix, Foundry formal invariants, oracle anti-pollution defense, emergency controls, and audit checklist. |
| `08-INFRASTRUCTURE.md` | Lean vs. Production deployment topologies, CI/CD GitHub Actions, RPC failover, keeper redundancy, and observability/alerting. |
| `09-GTM-BUSINESS.md` | Hackathon GTM, Mainnet bootstrapping (ALM B2B2LP + MCP Agent distribution), unit economics, competitive moat, and 12-month roadmap. |
| `artifacts/schema.sql` | Executable PostgreSQL 16 + TimescaleDB schema for production indexing. |
| `artifacts/mcp-tools.json` | Machine-readable JSON Schema definitions for `@vise-protocol/mcp-server`. |
