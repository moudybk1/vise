---
version: 1
slug: "app-terminal-page-tsx"
primary_target: "app/terminal/page.tsx"
related_targets: []
---

# Quote terminal (`/terminal`)

Mode: Operate. User: a judge with a testnet wallet walking the lifecycle in minutes: mint test tokens, deposit an out-of-range slot or pick one, read the fixed premium, buy, push the price, wait for expiry, settle, claim. States that matter: not configured, RPC failing, no wallet, wrong network, slot available / locked / in range / closed, option active / expired and unsettled / settled, transaction pending / failed. Everything is live chain state; there is no simulated data.

## Direction contract

THESIS: The premium leads. The fixed cost is the largest thing on the screen and every amount carries its unit. Refuses the trading-dashboard wall of stat tiles and candlesticks.

OWN-WORLD: The identity manual's terminal plate. Canvas #0A0B0D, surface #14161A, 1px #262A32 rules, Oat text, square corners. Roboto for interface, Cousine tabular numerals for amounts, mono uppercase labels with " / " separators. Slate bars for liquidity on the curve, Amber for option-clamped, Emerald for in the money. Iris only in the logo. The one filled button is Oat with Aubergine text.

STORY: Read the pool, pick a slot, see what it costs, sign, watch the bar turn amber, settle at expiry.

FIRST VIEWPORT: Top bar with the signature, network and wallet. Left two thirds: pair name, ENS name, spot / TWAP / volatility on one ruled line, then the "Liquidity by price tick" histogram with a dotted spot line and its legend, then the slot table. Right third: the quote panel with the premium at 3.5rem mono, Strike / Duration / Collateral rows, and "Review quote".

FORM: The brand kit's terminal plate, extended. seed: none (pinned) — "for the brand guide and logo you can refer to @Vise-Brand-Kit/".

Signature interaction: selecting a slot in the table or on the chart re-quotes onchain; buying turns its bars amber in place. Motion: 150 to 200ms state transitions only.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
