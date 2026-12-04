---
version: 1
slug: "app-terminal-page-tsx"
primary_target: "app/terminal/page.tsx"
related_targets: []
---

# Quote terminal (`/terminal`)

Mode: Operate. User: a judge with a testnet wallet walking the lifecycle in minutes: mint test tokens, deposit an out-of-range slot or pick one, read the fixed premium, buy, push the price, wait for expiry, settle, claim. States that matter: not configured, RPC failing, no wallet, wrong network, slot available / locked / in range / closed, option active / expired and unsettled / settled, transaction pending / failed. Everything is live chain state; there is no simulated data.

Owner feedback on the previous build (2026-12-05): too dense, hierarchy unclear, generic, the flow is hard to follow.

## Direction contract

THESIS: The premium leads and the next step is always named. One numbered step row says where the visitor is in the lifecycle; the fixed cost is the largest thing on the screen. Refuses the trading-dashboard wall of rounded cards, pills and duplicate strike pickers it replaces.

OWN-WORLD: Same world as the landing page. Canvas #0A0B0D, surface #14161A, 1px #262A32 rules, Oat text. Tinos for the pair and panel titles, Roboto for interface, Cousine tabular numerals for amounts and uppercase labels. Things you press are pills; things you read are square and ruled. Slate bars for liquidity on the curve, Oat for an open Vise slot, Amber for option-clamped, Emerald for in the money. Iris is light only: the active step's rule, the selected tab, the selection marker, focus.

STORY: Connect, mint, pick a strike, see what it costs, sign, move the price, settle at expiry.

FIRST VIEWPORT: Top bar with the signature and wallet. Under it the pair in Tinos with spot, TWAP, volatility and fee on one ruled line, then the four-step row with the current step lit. Left two thirds: "Liquidity by price" chart with a dashed spot line and legend, then the tabbed tables. Right third: one corner-ticked trade panel with the premium at 3rem mono, duration, payoff at expiry, and one Oat pill that names the action and the amount.

FORM: The product's own shell, simplified, in the landing page's world. seed: none (pinned) — "redesign seperti web ini https://www.lapa.ninja/post/glowfinance/ cuman tetap gunakan brand identity kita". The terminal itself is pinned by the confirmed answers: scope "Landing + Terminal (Recommended)", and the complaints "Terlalu padat / ramai, Hierarki tidak jelas, Generik, kurang berkarakter, Alurnya membingungkan".

Signature interaction: the lifecycle step row, the same numbered Iris-ruled steps as the landing page, ticking off as the wallet moves through them. Selecting a slot in the table or on the chart re-quotes onchain. Motion: 150 to 200ms state transitions only.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
