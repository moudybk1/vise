# 05 — API, WebSocket, ENSv2 & MCP Specification

**Base REST URL:** `https://api.vise.exchange/v1` (Hackathon Lean Mode: `https://<vercel-app>.vercel.app/api/v1`)  
**WebSocket URL (Production):** `wss://ws.vise.exchange/v1`  
**MCP Package:** `@vise-protocol/mcp-server` (Transports: `stdio` + `SSE`)

---

## 1. REST API Endpoints

| Method | Endpoint | Mode | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/pools` | Lean & Prod | Returns all Vise-enabled Uniswap v4 pools with ENSv2 names, spot tick, TWAP, EWMA vol, and `quoteCurrency`. |
| `GET` | `/pools/:poolId/slots` | Lean & Prod | Lists OOR liquidity slots (`?type=CALL\|PUT&status=AVAILABLE\|LOCKED`). |
| `POST` | `/quote` | Lean & Prod | Computes deterministic onchain USDC premium quote, fee breakdown, ENSIP-26 cap check, and unsigned `buyOption()` calldata. |
| `GET` | `/options/:optionId` | Lean & Prod | Returns active/settled option details, locked ERC-6909 collateral, live unrealized PnL, and expiry countdown. |
| `GET` | `/agents/:ensName/positions` | Lean & Prod | Resolves ENSv2 subname live and returns active hedges, ENSIP-26 limits, ENSIP-31 preference, and historical PnL. |
| `GET` | `/analytics/lp-yield/:poolId` | Lean & Prod | Compares realized APY of passive Uniswap v4 LP vs. Vise-enabled LP (historical backtest + live earned premiums). |
| `POST` | `/demo/simulate-shock` | Testnet Only | Helper endpoint for Sepolia hackathon demo to execute a configured testnet swap pushing spot past strike. |

### 1.1 Example: `POST /v1/quote`

**Request:**
```json
{
  "poolId": "0x9c4e8a1b2f04d6c7e8a9b0c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c97b1a",
  "slotId": 42,
  "durationSeconds": 3600,
  "buyerEns": "macro-01.agents.vise.eth"
}
```

**Response (`200 OK`):**
```json
{
  "quoteId": "qt_01K9V8M2X4",
  "slotId": 42,
  "poolEns": "eth-usdc.pools.vise.eth",
  "optionType": "CALL",
  "strikeTick": 80340,
  "strikePriceQuote": "3100.00",
  "spotPriceQuote": "3000.00",
  "ewmaVolatility": "0.6240",
  "collateral": {
    "currency": "0xWETH...",
    "symbol": "mWETH",
    "amount": "1000000000000000000"
  },
  "premium": {
    "currency": "0xUSDC...",
    "symbol": "mUSDC",
    "decimals": 6,
    "total": "24500000",
    "lpShare94": "23030000",
    "protocolFee4": "980000",
    "keeperBounty2": "490000"
  },
  "ensCompliance": {
    "buyerEns": "macro-01.agents.vise.eth",
    "ensip26MaxPremiumUsd": "250.00",
    "withinSpendingCap": true,
    "ensip31Preference": "eip155:11155111/erc20:0xUSDC...",
    "settleInQuote": true
  },
  "tx": {
    "to": "0x8A2f...4080",
    "data": "0x4a7b2c...",
    "value": "0",
    "estimatedGas": "242000"
  },
  "validUntil": 1764702400
}
```

### 1.2 Standard Error Codes

| HTTP Status | Code | Meaning |
| :--- | :--- | :--- |
| `400` | `SLOT_NOT_OOR` | Requested slot is currently in-range relative to `slot0.tick`. |
| `409` | `SLOT_ALREADY_LOCKED` | Slot is currently clamped by an active 0DTE option contract. |
| `422` | `EXCEEDS_ENSIP26_CAP` | Quoted USDC premium exceeds `agent.maxPremiumUsd` in buyer's ENSv2 record. |
| `422` | `INVALID_DURATION` | Duration outside `[MIN_DURATION, MAX_DURATION]`. |
| `503` | `RPC_DEGRADED` | Primary & fallback RPC endpoints unreachable. |

---

## 2. WebSocket Streams (Production Mode)

**Endpoint:** `wss://ws.vise.exchange/v1`

- **`pool:{poolId}:ticks`** — Real-time slot state changes (`AVAILABLE` -> `LOCKED` -> `SETTLED`), updated tick histogram bars, and live spot tick.
- **`pool:{poolId}:oracle`** — Pushes updated TWAP tick and EWMA annualized volatility immediately after every public `afterSwap`.
- **`agent:{ensName}:lifecycle`** — Real-time execution confirmations, expiry T-60s countdown alerts, and settlement payoff receipts.

---

## 3. ENSv2 Record Schema (Sepolia / Mainnet)

All addresses and agent policies are resolved dynamically via `@vise-protocol/sdk` using Viem + ENSv2 resolver contracts:

| Subname | Standard | Key | Example Value |
| :--- | :--- | :--- | :--- |
| `eth-usdc.pools.vise.eth` | ENSIP-26 | `vise.hookAddress` | `0x8A2f...4080` |
| `eth-usdc.pools.vise.eth` | ENSIP-26 | `vise.poolId` | `0x9c4e...7b1a` |
| `eth-usdc.pools.vise.eth` | ENSIP-26 | `vise.quoteCurrency` | `0xUSDC...` |
| `eth-usdc.pools.vise.eth` | ENSIP-26 | `agent.mcp` | `https://mcp.vise.exchange/sse` |
| `macro-01.agents.vise.eth` | ENSIP-25 | `agent.registry` | `eip155:11155111:0xERC8004...` |
| `macro-01.agents.vise.eth` | ENSIP-26 | `agent.role` | `0dte-hedging-agent` |
| `macro-01.agents.vise.eth` | ENSIP-26 | `agent.maxPremiumUsd` | `250` |
| `macro-01.agents.vise.eth` | ENSIP-28 | `accounts.owned` | `eip155:11155111:0xAgentWallet...` |
| `macro-01.agents.vise.eth` | ENSIP-31 | `payment.preference` | `eip155:11155111/erc20:0xUSDC...` |

---

## 4. Model Context Protocol (MCP) Server Specification

Package: `@vise-protocol/mcp-server` (full JSON schema provided in `artifacts/mcp-tools.json`).

| Tool Name | Purpose | Key Inputs |
| :--- | :--- | :--- |
| `vise_discover_hedges` | Resolves `*.pools.vise.eth` via ENSv2 and returns ranked available OOR Call/Put slots matching target moneyness and notional. | `pair`, `direction` (`CALL`\|`PUT`), `maxOtmPercent`, `minNotionalUsd` |
| `vise_quote_option` | Calls `ViseHook.quotePremium()` and checks buyer's ENSIP-26 `maxPremiumUsd` guardrail + ENSIP-31 payout routing. | `slotId`, `durationSeconds`, `buyerEns` |
| `vise_build_buy_tx` | Builds verified, slippage-guarded calldata for `ViseHook.buyOption()` ready for agent wallet signing. | `slotId`, `durationSeconds`, `maxPremiumQuote`, `buyerEns` |
| `vise_check_settlement` | Inspects active option expiry, live internal TWAP vs. strike price, unrealized intrinsic payoff, and settlement readiness. | `optionId` |
