# 06 — Database & Onchain Indexing Architecture

Vise operates in **two cleanly separated data modes** sharing identical TypeScript response interfaces in `@vise-protocol/sdk`:
1. **Lean Hackathon Mode (48-Hour MVP):** Zero external database or indexer ops; reads live canonical state directly from Sepolia via `viem` Multicall + `eth_getLogs` inside Next.js API Routes with a 3–5 second TTL cache.
2. **Production Mainnet Mode (Post-Hackathon):** Reorg-safe **Ponder** event indexer projecting into **PostgreSQL 16 + TimescaleDB** with **Redis** hot caching.

---

## 1. Lean Hackathon Mode (48-Hour MVP Data Layer)

To eliminate 8–12 hours of DevOps setup and guarantee **zero indexer lag** during live ETHGlobal judging:

| Data View | Source | Caching Strategy |
| :--- | :--- | :--- |
| **Pool Config, Spot Tick, TWAP, EWMA Vol** | `viem.multicall()` -> `PoolManager.getSlot0()`, `ViseHook.poolConfigs()`, `ViseHook.poolOracles()` | `3s` in-memory Next.js cache |
| **Active & Locked Liquidity Slots** | `viem.multicall()` iterating `1..nextSlotId` on `ViseHook.slots(id)` | `3s` in-memory cache; invalidated immediately on UI tx receipt |
| **Active Options & Settlement Queue** | `viem.multicall()` iterating `1..nextOptionId` on `ViseHook.options(id)` | Polled every `6s` by Settlement Keeper & UI |
| **Historical Execution Feed & Yield Totals** | `publicClient.getLogs()` filtered by `ViseHook` deployment block -> `latest` | `10s` in-memory cache |
| **ENSv2 Records (ENSIP-25/26/28/31)** | Direct `viem` ENS text record reads against Sepolia ENSv2 | `30s` cache with manual "Refresh ENS" button in UI |

---

## 2. Production Mainnet Mode (PostgreSQL 16 + TimescaleDB)

Full executable DDL is packaged in `artifacts/schema.sql`.

### 2.1 Entity-Relationship Overview
- **`pools`** (`pool_id` PK) — Canonical Uniswap v4 pools registered with `ViseHook`, including dynamic `quote_currency`, `quote_is_currency1`, `ens_name`, current tick, TWAP, and EWMA vol.
- **`liquidity_slots`** (`slot_id` PK, FK -> `pools`) — Individual LP OOR tick intervals, lock flags, active option reference, and cumulative USDC premiums earned.
- **`options`** (`option_id` PK, FK -> `liquidity_slots`, `pools`) — Complete 0DTE option records including `buyer_ens_node`, locked ERC-6909 collateral, USDC fee splits, ENSIP-31 `settle_in_quote` flag, expiry, settlement TWAP, and payoff.
- **`agent_identities`** (`ens_node` PK) — Synced ENSv2 registry cache tracking agent wallets (ENSIP-28), max premium caps (ENSIP-26), payout preferences (ENSIP-31), and realized hedge volume.
- **`pool_telemetry`** (TimescaleDB Hypertable) — Time-series snapshots of `spot_tick`, `twap_tick`, `ewma_vol_x18`, and `locked_liquidity` for APY comparison charts and historical volatility analytics.

### 2.2 Critical Indexes
- `idx_slots_pool_avail` on `liquidity_slots (pool_id, is_locked, option_side) WHERE status = 'ACTIVE'` — Sub-millisecond slot discovery for MCP `vise_discover_hedges`.
- `idx_options_expiry_active` on `options (expiry_at ASC) WHERE status = 'ACTIVE'` — Ordered priority queue for Settlement Keepers.
- `idx_telemetry_pool_time` on `pool_telemetry (pool_id, time DESC)` — Fast rolling volatility and LP yield backtest queries.

---

## 3. Redis Hot Cache & Coordination Keys (Production)

| Key Pattern | TTL | Purpose |
| :--- | :--- | :--- |
| `vise:quote:{slotId}:{duration}` | `5s` | Prevents redundant `eth_call` RPC spikes from high-frequency trading agents. |
| `vise:ens:{ensName}` | `60s` | Caches ENSv2 records; invalidated immediately upon `TextChanged` log. |
| `vise:keeper:lock:{optionId}` | `30s` | Distributed mutex (`SET NX EX`) preventing duplicate `settleOption()` gas collisions across standby keepers. |
| `vise:ratelimit:mcp:{ipOrEns}` | `60s` | Sliding-window rate limiting on public SSE MCP endpoints. |

---

## 4. Onchain Event Indexer Mapping (Ponder)

`ViseHook.sol` emits five concise, fully indexed events designed for deterministic state reconstruction:

```solidity
event PoolConfigured(PoolId indexed poolId, Currency baseCurrency, Currency quoteCurrency, bool quoteIsCurrency1, uint32 twapWindow, uint128 minSigmaX18);
event SlotCreated(uint256 indexed slotId, address indexed lpOwner, PoolId indexed poolId, int24 tickLower, int24 tickUpper, uint128 liquidity);
event OptionPurchased(uint256 indexed optionId, uint256 indexed slotId, address indexed buyer, bytes32 buyerEnsNode, OptionType optionType, uint256 collateralAmount, uint256 premiumQuote, uint64 expiry, bool settleInQuote);
event OptionSettled(uint256 indexed optionId, uint256 indexed slotId, OptionStatus status, int24 settlementTwapTick, uint256 buyerPayoff, uint256 lpReturn, address indexed keeper);
event OracleUpdated(PoolId indexed poolId, int24 spotTick, int24 twapTick, uint128 ewmaVarianceX18);
event SlotWithdrawn(uint256 indexed slotId, address indexed lpOwner, uint256 amount0, uint256 amount1);
```
