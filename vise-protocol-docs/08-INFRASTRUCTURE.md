# 08 — Infrastructure, DevOps & Observability

---

## 1. Dual-Mode Deployment Topology

### 1.1 Mode A: Lean Hackathon Infrastructure (48-Hour ETHGlobal MVP)
Optimized for **zero DevOps failure modes**, fast iteration, and real-time sync during live judging:

| Component | Runtime / Host | Configuration |
| :--- | :--- | :--- |
| **Smart Contracts** | Ethereum Sepolia (`CREATE2` via `HookMiner`) | Verified on Sepolia Etherscan + Sourcify |
| **Web Terminal + Lean API** | **Vercel** (Next.js 15 App Router) | Direct `viem` Multicall + `3s–5s` TTL cache; zero DB dependency |
| **MCP Server (`@vise-protocol/mcp-server`)** | **VPS / Railway** (Node.js 22 SSE endpoint) | Stateless container exposing `/sse` + `/health` |
| **Autonomous Hedger + Settlement Keeper** | **VPS** (PM2 / Docker Compose) | 2 separate funded Sepolia wallets (`AGENT_PK`, `KEEPER_PK`) to prevent nonce collisions |
| **RPC Layer** | **Alchemy Sepolia** (Primary) + **QuickNode / PublicNode** (Fallback) | Configured via Viem `fallback([http(primary), http(backup)], { rank: true })` |

### 1.2 Mode B: Mainnet Production Infrastructure (Post-Hackathon)
Target chains: **Unichain Mainnet** and **Base Mainnet** (sub-cent gas required for viable 0DTE settlement economics), with cross-chain ENSv2 resolution via CCIP-Read.

| Component | Runtime / Host | High-Availability & Scaling |
| :--- | :--- | :--- |
| **Web Terminal** | Vercel Edge Network | Global CDN, WAF, automatic immutable previews |
| **API Gateway + MCP Cluster** | Dockerized Node.js 22 behind Cloudflare + Nginx | Horizontally scaled stateless pods (`min 2 replicas`), rate-limited via Redis |
| **Event Indexer** | **Ponder** dedicated container | Reorg-safe finality tracking, dual archive RPC failover |
| **Primary Database** | Managed **PostgreSQL 16 + TimescaleDB** (Neon / AWS RDS) | Automated daily snapshots, point-in-time recovery (PITR), read replica for analytics |
| **Cache & Locks** | Managed **Redis** (Upstash / Elasticache) | `5s` quote cache, `60s` ENS cache, distributed keeper mutex locks |
| **Settlement Keepers** | 2x Geographically Isolated Workers (Primary + Standby) | Coordinated via Redis `SET NX` + automatic EIP-1559 gas bumping + Flashbots/private RPC |

---

## 2. Wallet Isolation & Key Management

Three strictly isolated keys prevent nonce deadlocks and contain blast radius:
1. **`DEPLOYER_LP_KEY`:** Deploys `ViseHook`, initializes pool, and seeds initial OOR liquidity slots (Testnet demo only; replaced by Hardware Multisig on Mainnet).
2. **`HEDGER_AGENT_KEY`:** Registered under `macro-01.agents.vise.eth` (ENSIP-28); funded only with bounded USDC budget matching ENSIP-26 `agent.maxPremiumUsd` + ETH for gas.
3. **`KEEPER_BOT_KEY`:** Dedicated settlement wallet holding minimal ETH gas float; automatically sweeps earned 2% USDC keeper bounties to treasury.

---

## 3. CI/CD Pipeline (GitHub Actions)

### Workflow 1: Smart Contracts (`.github/workflows/contracts.yml`)
Triggered on PR / push to `contracts/**`:
1. `forge fmt --check` — Enforces canonical Solidity formatting.
2. `forge build --sizes` — Verifies bytecode strictly `< 24,576 bytes` (EIP-170).
3. `forge test -vvv --fuzz-runs 1000` — Unit + fuzz verification.
4. `forge test --match-contract ViseInvariant --fuzz-runs 5000` — Solvency & payoff conservation invariants.
5. `slither . --fail-high` — Automated static security scan.

### Workflow 2: TypeScript Monorepo (`.github/workflows/apps.yml`)
Triggered on PR / push to `packages/**` or `apps/**`:
1. `pnpm install --frozen-lockfile`
2. `pnpm typecheck` (`tsc --noEmit` across `sdk`, `mcp-server`, `agent`, `web`)
3. `pnpm lint` (ESLint + Prettier)
4. `pnpm test` (Vitest parity tests verifying TypeScript pricing matches `VisePricing.sol` within `1 wei` + MCP JSON schema validation)
5. Auto-deploy `apps/web` preview to Vercel on every PR; production deploy on `main`.

---

## 4. Observability, Watchdogs & Alerting

| Layer | Tooling | Critical Alert Triggers (Telegram / PagerDuty) |
| :--- | :--- | :--- |
| **Smart Contract Events** | Tenderly Alerts / OpenZeppelin Defender | Any `settleOption()` revert; `ewmaVariance` pinned at floor/ceiling `> 1 hour`; unusual large withdrawal spike. |
| **Settlement Keeper** | Custom heartbeat + Prometheus/Grafana | Any expired option unsettled `> 4 blocks` past `expiry`; Keeper wallet gas `< 0.05 ETH`; RPC failure rate `> 2%`. |
| **API & MCP Server** | OpenTelemetry + Sentry | `5xx` error rate `> 0.5%`; quote p95 latency `> 250ms`; ENSv2 resolution failure. |
