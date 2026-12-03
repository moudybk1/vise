# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Fixed by the protocol docs (`vise-protocol-docs/03-MVP-EXECUTION.md`): Foundry contracts, a TypeScript SDK on viem, an MCP server, an agent/keeper process, and a Next.js App Router web app with Tailwind and wagmi. npm workspaces instead of pnpm (the local corepack pnpm shim is broken). Deploy target for the web app is Vercel.

## Users

Confirmed by the owner on 2026-12-03: the site is, for now, a hackathon demo on Ethereum Sepolia. The primary visitor is an ETHGlobal judge or tester with a testnet wallet who walks the whole option lifecycle in a few minutes: deposit out-of-range liquidity, buy a fixed-premium option, push the price, settle.

The protocol itself serves three roles (from `01-PRD.md`): a passive LP or liquidity-manager curator who wants yield on idle out-of-range ticks; an autonomous hedging agent that needs a fixed-cost, machine-discoverable 0DTE hedge inside a spending cap; and a settlement keeper collecting the 2% bounty.

## Product Purpose

Vise is a Uniswap v4 hook that turns out-of-range concentrated liquidity into fully collateralized, fixed-expiry 0DTE options. The LP's idle range is removed from the curve and held as ERC-6909 claims while an option is live; the buyer pays one upfront premium in the pool's quote token. The web app is the terminal for that lifecycle and the public face of the protocol. Success for this pass: every step is live onchain and verifiable from the terminal on Sepolia.

## Positioning

The option is written by liquidity that already exists in the pool and is already out of range, so there is no separate order book and no streaming premium: the buyer's maximum cost is known before signing, and the collateral covers every price path.

## Operating Context

- Network: Ethereum Sepolia with mock tokens (mWETH, mUSDC). Local development against anvil.
- The terminal is live only. There is no simulation mode; until the RPC URL and contract addresses (or ENS names) are configured it shows what is missing.
- Addresses and agent policy are read from ENS text records (`eth-usdc.pools.vise.eth`, `macro-01.agents.vise.eth`); environment variables are the fallback.
- Demo controls (mint test tokens, simulate a macro shock, trigger the agent hedge, settle) are part of the terminal on testnet.

## Capabilities and Constraints

- Premium split is fixed: 94% LP, 4% protocol, 2% keeper, all in the quote token.
- Slot states: available, locked, closed. Option states: active, settled in the money, settled out of the money.
- Settlement reads the hook's own TWAP, never the spot tick.
- No historical backtest dataset exists in this repository. The yield view shows live onchain premiums only.
- The contracts are unaudited.

## Brand Commitments

Binding, from `Vise-Brand-Kit/` (identity manual 2.0):

- Name: Vise. Tagline: "Options from idle liquidity."
- Symbol: a circle with one band cut out and slid aside. Use the supplied vector outlines; keep a quarter of the symbol's height clear around the signature; full signature at 96 px or wider.
- Palette: Aubergine `#2F203A`, Iris `#9577B8`, Oat `#F5EFE5`. Terminal: canvas `#0A0B0D`, surface `#14161A`, border `#262A32`. Chart signals: Slate `#8995A6` active AMM ticks, Amber `#FFB547` option-clamped ticks, Emerald `#45C398` in-the-money settlement. Iris is for the brand mark, not chart data.
- Type: Liberation Serif for display, Roboto for interface, Liberation Mono for amounts (tabular, lining numerals).
- Voice: name what moves, the action the user can take, and the amount involved. "Review quote" on the button, "Premium 24.50 mUSDC" beside the amount. Units stay beside each amount.

## Evidence on Hand

- Protocol specification: `vise-protocol-docs/` (PRD, blueprint, user flows, API and MCP spec, security, infrastructure, GTM).
- Brand kit: `Vise-Brand-Kit/` (logos, favicon, social card, tokens, identity manual).
- Absent, and not to be invented: customers, TVL, audited status, testimonials, backtest results, partner logos.

## Product Principles

1. The premium leads. The fixed cost is the first number a buyer sees.
2. Show the state of the liquidity, not a description of it: which ticks are in the pool, which are clamped, which settled in the money.
3. Every claim is checkable onchain. Link the transaction, name the record, show where an address came from.
4. Say what is not configured or not known instead of filling the gap.
