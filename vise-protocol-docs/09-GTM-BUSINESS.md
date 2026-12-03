# 09 — Go-To-Market (GTM), Unit Economics & Roadmap

---

## 1. Phase 0: ETHGlobal Hackathon GTM (Winning the Room)

### 1.1 Tailored Sponsor Positioning
- **For Uniswap Foundation Judges ($3,000 + Finalist):** Position Vise as a **reference blueprint for Uniswap v4 ERC-6909 internal accounting**—solving AMM's most persistent capital inefficiency (out-of-range idle liquidity + LVR) using only **2 minimal hook flags** and zero fragmented external orderbooks. Highlight the technical depth in `FEEDBACK.md`.
- **For ENS Judges ($5,000):** Position ENSv2 as the **autonomous discovery, policy, and settlement routing fabric**—not a cosmetic label. Demonstrate live Sepolia resolution of `eth-usdc.pools.vise.eth` and `macro-01.agents.vise.eth` governing ENSIP-26 spending caps, ENSIP-28 wallet consent, and ENSIP-31 automatic USDC payout routing.
- **For ETHGlobal Main Stage Finalist Judges:** Anchor the pitch on a single quantitative chart: a **30-day historical ETH/USDC backtest** comparing realized APY of a passive Uniswap v4 LP vs. a Vise-enabled LP capturing 0DTE option premiums during volatile regimes.

---

## 2. Phase 1: Mainnet Bootstrapping (Days 1 – 90)

Derivatives protocols typically fail due to the two-sided cold-start problem. Vise bypasses cold-start by plugging into **existing liquidity managers** on the supply side and **agent frameworks** on the demand side:

### 2.1 Supply-Side Strategy: B2B2LP via Automated Liquidity Managers (ALMs)
- Do **not** spend mercenary token emissions acquiring individual retail LPs.
- Partner directly with **ALMs & Vault Curators** (Arrakis, Gamma, Bunni, Gauntlet/Steakhouse-style curators deploying on **Unichain** and **Base**).
- **The Pitch:** Integrating Vise as an out-of-range adapter requires zero directional risk change (their ticks are already OOR) while adding **+4% to +12% real USDC yield**—allowing partner ALMs to outperform competing vaults on realized APY.
- **Initial Pair Discipline:** Launch exclusively on the 2 highest-volatility, deepest pairs: **`ETH/USDC`** and **`WBTC/USDC`**.

### 2.2 Demand-Side Strategy: MCP-First Agent Distribution
- Publish `@vise-protocol/mcp-server` on NPM and submit native hedging plugins/skills directly to **Coinbase AgentKit**, **ElizaOS**, **Olas**, and **Virtuals**.
- Expose one high-leverage primitive to every Web3 agent developer:
  `vise_discover_hedges` + `vise_build_buy_tx` -> *"Protect my treasury against a >4% drop over the next 4 hours for under $50 USDC."*
- **Macro Catalyst Campaigns ("FOMC / CPI Days"):** Concentrate marketing, partner integrations, and vault liquidity boosts around scheduled US macro catalysts (CPI, FOMC, ETF flows) when 0DTE hedging demand surges 5x–10x.

---

## 3. Business Model & Unit Economics

### 3.1 Fee Architecture (100% Denominated in `quoteCurrency` / USDC)

| Recipient | Share of Option Premium | Purpose |
| :--- | :--- | :--- |
| **Liquidity Provider (LP)** | **94.0%** | Immediate upfront real USDC yield on previously 0% idle capital. |
| **Vise Protocol Treasury** | **4.0%** | Sustainable protocol revenue, audits, and oracle/infra funding. |
| **Settlement Keeper** | **2.0%** | Guaranteed permissionless incentive ensuring timely settlement. |

### 3.2 Additional Monetization Streams (Phase 2)
- **Protocol-Owned Settlement Keeper:** Running Vise's primary low-latency keeper alongside public searchers captures a portion of the 2% keeper bounty organically.
- **Institutional / High-Frequency Agent API (x402-Ready):** Dedicated low-latency quoting, MEV-protected private submission, and custom tick-hedging endpoints monetized per-request via HTTP `x402` micropayments or monthly B2B SLAs.

### 3.3 Illustrative Revenue Projection (Post-Launch Maturity)

| Metric | Conservative ($10M OOR TVL) | Base Case ($25M OOR TVL) | Scale ($100M OOR TVL) |
| :--- | :--- | :--- | :--- |
| Weekly OOR Turnover into 0DTE Options | 2.5x | 3.0x | 3.5x |
| Avg. Upfront 0DTE Premium | 0.75% | 0.80% | 0.80% |
| **Monthly Option Premium Volume** | **$812,500** | **$2,600,000** | **$12,133,000** |
| **Additive USDC Yield Paid to LPs (94%)** | **$763,750 / mo** | **$2,444,000 / mo** | **$11,405,000 / mo** |
| **Vise Protocol Revenue (4%)** | **$32,500 / mo** | **$104,000 / mo** | **$485,320 / mo** |
| **Annualized Protocol Run-Rate (ARR)** | **~$390k** | **~$1.25M** | **~$5.82M** |

---

## 4. Competitive Moat Matrix

| Competitor Category | Structural Weakness | Vise Structural Advantage |
| :--- | :--- | :--- |
| **Orderbook Options (Derive / Aevo)** | Requires isolated collateral & dedicated options market makers; poor depth on volatile long-tail assets. | Piggybacks natively on Uniswap v4 spot depth via ERC-6909—zero separate orderbook cold-start. |
| **Perpetual AMM Options (Panoptic)** | Unbounded streaming premia break autonomous agents' deterministic spending limits and ENSIP-26 caps. | **Fixed upfront USDC premium + hard 0DTE expiry**—exact max loss known before signing a single byte. |
| **Dynamic-Fee Uniswap v4 Hooks** | Only adjust swap fees when in-range; out-of-range liquidity still earns **0%**. | Directly monetizes the out-of-range tail itself, turning AMM's core weakness into an options market. |

---

## 5. 12-Month Post-Hackathon Roadmap

| Quarter | Milestones | Target Metrics |
| :--- | :--- | :--- |
| **Q1 (Months 1–3)** | Independent security audit (Spearbit/Cantina), Halmos formal verification, incentivized "Agentic Hedging Arena" on Unichain Sepolia with 5+ partner agent teams. | Zero High/Med audit issues; 1,000+ settled testnet 0DTE contracts. |
| **Q2 (Months 4–6)** | Guarded Mainnet Launch on **Unichain & Base** (`$5M` TVL cap) for `ETH/USDC` & `WBTC/USDC`; onboard first 2 ALM vault partners; publish MCP plugins to AgentKit & ElizaOS. | `$5M` OOR TVL; `>= 25` active weekly hedging agents. |
| **Q3 (Months 7–9)** | **Vise V2 Upgrade:** Multi-LP Pooled Tick Tranches (ERC-4626), transferable ERC-721 option receipts, x402-gated institutional volatility feeds, lift TVL cap to `$25M`. | `$25M` TVL; `~$100k/mo` protocol revenue. |
| **Q4 (Months 10–12)** | Multi-chain expansion (Arbitrum, Ethereum Mainnet) + permissionless 0DTE option creation on long-tail Uniswap v4 pools (governance tokens, RWAs, liquid restaking tokens). | `$50M+` TVL; default 0DTE hedging layer for EVM agent frameworks. |
