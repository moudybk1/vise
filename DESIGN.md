---
name: Vise
description: Options from idle liquidity.
colors:
  aubergine: "#2f203a"
  iris: "#9577b8"
  oat: "#f5efe5"
  canvas: "#0a0b0d"
  surface: "#14161a"
  raised: "#1b1e24"
  line: "#262a32"
  tick: "#8995a6"
  clamped: "#ffb547"
  itm: "#45c398"
  danger: "#f0705a"
  ink-2: "#5a4d63"
  rule: "#cdc5cb"
  aubergine-2: "#45325a"
  aubergine-rule: "#4b3a57"
  aubergine-ink: "#cfc3d6"
  oat-2: "#b5afa6"
  oat-3: "#8d8880"
typography:
  display:
    fontFamily: "Tinos, 'Liberation Serif', Georgia, serif"
    fontSize: "clamp(3.25rem, 7.4vw, 6rem)"
    fontWeight: 400
    lineHeight: 0.98
    letterSpacing: "-0.035em"
  headline:
    fontFamily: "Tinos, 'Liberation Serif', Georgia, serif"
    fontSize: "clamp(2.25rem, 4.4vw, 3.5rem)"
    fontWeight: 400
    lineHeight: 0.98
    letterSpacing: "-0.035em"
  title:
    fontFamily: "Tinos, 'Liberation Serif', Georgia, serif"
    fontSize: "clamp(1.75rem, 2.6vw, 2.25rem)"
    fontWeight: 400
    lineHeight: 1.08
    letterSpacing: "-0.02em"
  title-terminal:
    fontFamily: "Roboto, Arial, sans-serif"
    fontSize: "1.75rem"
    fontWeight: 500
    lineHeight: 1.25
    letterSpacing: "-0.015em"
  lead:
    fontFamily: "Roboto, Arial, sans-serif"
    fontSize: "clamp(1.1875rem, 1.6vw, 1.375rem)"
    fontWeight: 400
    lineHeight: 1.45
  body:
    fontFamily: "Roboto, Arial, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 400
    lineHeight: "1.75rem"
  body-terminal:
    fontFamily: "Roboto, Arial, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 400
  label:
    fontFamily: "Cousine, 'Liberation Mono', Consolas, monospace"
    fontSize: "0.6875rem"
    fontWeight: 400
    lineHeight: "1rem"
    letterSpacing: "0.09em"
  amount:
    fontFamily: "Cousine, 'Liberation Mono', Consolas, monospace"
    fontSize: "0.9375rem"
    fontWeight: 400
    letterSpacing: "-0.01em"
    fontFeature: "'tnum', 'lnum'"
  amount-lead:
    fontFamily: "Cousine, 'Liberation Mono', Consolas, monospace"
    fontSize: "3.5rem"
    fontWeight: 400
    lineHeight: 1
    letterSpacing: "-0.03em"
    fontFeature: "'tnum', 'lnum'"
rounded:
  none: "0px"
spacing:
  gutter-terminal: "1rem"
  gutter-terminal-sm: "1.5rem"
  gutter: "1.25rem"
  gutter-sm: "2rem"
  gutter-lg: "3rem"
  column-gap: "4rem"
  section: "5rem"
  section-lg: "7rem"
components:
  button-paper:
    backgroundColor: "{colors.aubergine}"
    textColor: "{colors.oat}"
    rounded: "{rounded.none}"
    height: "3.25rem"
    padding: "0 1.75rem"
  button-oat:
    backgroundColor: "{colors.oat}"
    textColor: "{colors.aubergine}"
    rounded: "{rounded.none}"
    height: "2.75rem"
    padding: "0 1rem"
  button-oat-disabled:
    backgroundColor: "{colors.line}"
    textColor: "{colors.oat-3}"
  button-secondary:
    textColor: "{colors.oat}"
    rounded: "{rounded.none}"
    height: "2.25rem"
    padding: "0 0.75rem"
  button-secondary-hover:
    backgroundColor: "{colors.raised}"
  segmented-option:
    textColor: "{colors.oat-3}"
    rounded: "{rounded.none}"
    height: "2.25rem"
    padding: "0 0.5rem"
  segmented-option-checked:
    backgroundColor: "{colors.line}"
    textColor: "{colors.oat}"
  field:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.oat}"
    typography: "{typography.amount}"
    rounded: "{rounded.none}"
    height: "2.75rem"
    padding: "0 5rem 0 0.75rem"
  table-row-selected:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.oat}"
    height: "2.5rem"
  aside-panel:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.none}"
    width: "24rem"
    padding: "1.5rem"
---

# Design System: Vise

## Overview

**Creative North Star: "The Identity Manual, Opened to the Terminal Plate"**

Vise ships as two pages of one printed manual. The landing page is the manual's paper: Oat ground, Aubergine ink, a tight display serif, and the symbol itself doing the explaining. The terminal is the manual's dark plate: near-black canvas, 1px rules, Oat text, mono figures. Both are flat, square and ruled. Nothing floats, nothing glows, nothing is rounded.

The system is built to state amounts. The fixed premium is the largest thing on the terminal (3.5rem mono), every figure sits beside its unit, and structure comes from ruled ledgers of term and value, not from boxes. Colour is rationed by meaning: Iris belongs to the brand mark, and three chart colours each say one thing about a range of liquidity.

Density differs by surface, not by vocabulary. The paper page is generous (5rem to 7rem between sections, lines held to 40 to 62ch); the plate is compact (0.8125rem interface text, 2.25rem to 2.75rem controls, 2.5rem table rows). The same labels, rules and numerals appear on both.

**Key Characteristics:**
- Two grounds, one vocabulary: Oat paper with Aubergine ink, and a canvas plate with Oat ink.
- Square corners, 1px rules, no shadows.
- Ruled ledgers instead of cards.
- Mono uppercase labels joined with " / ".
- Tabular mono amounts, always with their unit.
- Two authored motions, both telling the mechanism; everything else is a short colour change.

## Colors

Three brand colours, a four-step dark plate, three chart signals, and text steps tinted from the ink of each ground.

### Primary
- **Aubergine** (`aubergine`): ink, rules of emphasis and the filled button on paper; the footer band; the text of the Oat button on the plate. Selection and focus ring on paper.
- **Oat** (`oat`): the paper ground; primary text, the one filled button, selection, focus ring and selected-state marks on dark surfaces.

### Secondary
- **Iris** (`iris`): the band of the brand mark, and nothing else. It appears in the symbol on the landing page, the supplied logo files and the favicon.

### Tertiary
- **Slate** (`tick`): liquidity on the curve. Active AMM ticks are solid Slate; an open Vise slot is Slate with a 2px Oat top cap.
- **Amber** (`clamped`): a range clamped for an option, taken off the curve.
- **Emerald** (`itm`): a clamped range that is in the money.
- **Danger** (`danger`): a failed read, a failed transaction, an invalid field. Text and 1px border only, never a fill behind text.

### Neutral
- **Canvas** (`canvas`): the terminal ground, the landing page's lifecycle band, and the inside of fields.
- **Surface** (`surface`): the terminal's right-hand trade column, code blocks, row hover.
- **Raised** (`raised`): selected table row, hovered chart column, menus, the pinned transaction bar, skeletons.
- **Line** (`line`): every rule and border on dark; the checked segment; the disabled button.
- **Oat 2** (`oat-2`) and **Oat 3** (`oat-3`): secondary and tertiary text on dark. Oat 3 also carries units beside amounts and unselected controls.
- **Ink 2** (`ink-2`): secondary text on paper.
- **Rule** (`rule`): every rule on paper, and the resting underline of text links.
- **Aubergine 2** (`aubergine-2`), **Aubergine rule** (`aubergine-rule`) and **Aubergine ink** (`aubergine-ink`): the Aubergine band's own steps. The hover of the filled button on paper, the rule above the footer line, and secondary text on the band.

### Named Rules
**The Mark Only Rule.** Iris appears in the brand mark and nowhere else: not in charts, not in links, not in selection, not in focus rings.

**The Signal Rule.** In a chart, Slate is on the curve, an Oat cap marks a Vise slot, Amber is clamped for an option, Emerald is clamped and in the money. A legend with those four entries sits beside every chart. Outside a chart, Amber and Emerald keep one status meaning each: Amber is waiting on something (a transaction in flight, a missing variable, an expired option nobody has settled), Emerald is done or live. They are never decoration.

**The Ink Follows the Ground Rule.** On paper the selection, focus ring (2px, 2px offset) and filled button are Aubergine. On any dark surface they are Oat. Dark surfaces opt in with the `on-dark` class.

## Typography

**Display Font:** Tinos (with Liberation Serif, Georgia, serif)
**Body Font:** Roboto (with Arial, sans-serif)
**Label/Mono Font:** Cousine (with Liberation Mono, Consolas, monospace)

**Character:** A newspaper serif set large and tight over a neutral grotesque, with a typewriter mono for anything that is a label, a name or a number. The brand kit names Liberation Serif and Liberation Mono; the build ships their metric-compatible siblings Tinos and Cousine. Loaded weights: Tinos 400; Roboto 400, 500, 700; Cousine 400, 700.

### Hierarchy
- **Display** (400, clamp(3.25rem, 7.4vw, 6rem), 0.98, -0.035em): the landing page headline only. Balanced wrap.
- **Headline** (400, clamp(2.25rem, 4.4vw, 3.5rem), 0.98): section headings on paper and in the dark bands, held to 14 to 18ch.
- **Title** (400, clamp(1.75rem, 2.6vw, 2.25rem), 1.08, -0.02em): the sentence that changes with each lifecycle stage.
- **Terminal title** (Roboto 500, 1.75rem, -0.015em): the pair name and full-page terminal states. The serif does not appear on the terminal.
- **Lead** (400, clamp(1.1875rem, 1.6vw, 1.375rem), 1.45): the one sentence under the display line, max 42ch.
- **Body** (400, 1.125rem / 1.75rem): section introductions, 40 to 58ch. Ledger text steps down to 1.0625rem and 0.9375rem.
- **Terminal body** (400, 0.8125rem): the terminal's default for controls, tables and notes; 0.75rem for help text and axis figures.
- **Label** (Cousine 400, 0.6875rem / 1rem, 0.09em, uppercase): terminal section headings, table headers, ledger terms, nav links, status lines.
- **Amount** (Cousine 400, tabular lining numerals, -0.01em): every number, address, ENS name, record key and tool name. The upfront premium and the expiry countdown are 3.5rem with line-height 1 and -0.03em.

### Named Rules
**The Unit Rule.** Every amount carries its unit beside it, in the same mono, one text step quieter in colour: "3.66 mUSDC", never a bare number. Table columns put the unit in the header instead.

**The Slash Rule.** Labels that carry more than one fact join them with " / " ("Slot 3 / Call", "Testnet demo / Mock tokens / Unaudited contracts"). Token symbols keep their own case inside an uppercase label.

## Layout

The landing page runs in a single shell: 90rem maximum width, gutters of 1.25rem, 2rem from `sm`, 3rem from `lg`. Sections are two-column asymmetric grids from `lg` (7fr / 5fr for the hero and footer, 5fr / 7fr for terms and lifecycle, with a 4rem column gap) and one column below. Vertical rhythm is 5rem per section, 7rem from `lg`. The header is 4rem tall. Dark bands (canvas, Aubergine) run full bleed with the shell inside them.

The terminal is edge to edge under a 3rem top bar. From `lg` it is two columns: a fluid main column (pool header, chart, tabbed tables) and a fixed 24rem trade column on Surface, divided by a 1px rule. Below `lg` everything is one column in reading order: pool, quote, chart, tables, wallet. Gutters are 1rem, 1.5rem from `sm`. A transaction in flight is a bar pinned to the bottom edge. Tables hide secondary columns below `sm` and scroll sideways rather than wrapping.

## Elevation & Depth

Flat. No shadows, no blur, no gradients anywhere in the build. Depth on the plate is tonal: Canvas, then Surface, then Raised, each separated by a 1px Line rule. The only layered elements (the wallet menu, the pinned transaction bar) sit on Raised with a 1px border.

### Named Rules
**The Ruled Ledger Rule.** Grouped facts are a list with a 1px rule above each row and one closing rule below, term on the left, value on the right. There are no cards.

## Shapes

Every corner is square (0px). Borders and rules are 1px; the only heavier lines are 2px and each marks a state: the active lifecycle stage and active tab (2px top or bottom edge in Oat), the Oat cap on a Vise slot, and the 3px Oat underline beneath the selected slot's bars. Status marks are small solid squares (6px to 10px), never circles. The one curve in the system is the brand symbol.

## Components

### Buttons
Plain, square, and few: one filled button per ground.
- **Shape:** square (0px), no border on the filled variants.
- **Primary on paper:** Aubergine fill, Oat text, Roboto 500 at 1rem, 3.25rem tall, 1.75rem side padding. On the Aubergine band it inverts to Oat fill with Aubergine text.
- **Primary on the plate:** Oat fill, Aubergine text, Roboto 500 at 0.875rem, 2.75rem tall, full width of its panel. Disabled: Line fill, Oat 3 text.
- **Secondary:** 1px Line border, Oat text, 0.8125rem, 2.25rem tall. Hover: border steps to Oat 3 and the fill to Raised.
- **Quiet:** underlined Oat 2 text at 0.8125rem; hover brings text and underline to Oat.
- **Hover / Focus:** colour only, 150ms on the plate and 200ms on paper. Filled buttons press 1px down on active. Focus is the global 2px ring.

### Segmented control
A row of equal options inside one 1px Line border, divided by 1px rules, 2.25rem tall. Checked: Line fill, Oat text. Unchecked: Oat 3 text, Raised on hover.

### Ledgers
- **Corner Style:** square.
- **Background:** none; the ground shows through.
- **Border:** 1px rule above each row, one below the list (Rule on paper, Line on the plate).
- **Internal Padding:** 0.625rem vertical on the plate; 0.875rem to 1.25rem on paper.
- **On paper:** two columns from `sm`, a fixed term column (9rem label, or 13.5rem mono key) and the text.
- **On the plate:** label left in Oat 2 at 0.8125rem, mono amount right in Oat at 0.9375rem, optional right-aligned note beneath in Oat 3.

### Inputs / Fields
- **Style:** Canvas fill, 1px Line border, square, 2.75rem tall, mono text; the unit sits inside the right edge in Oat 3.
- **Focus:** border steps to Oat 3, plus the global ring.
- **Error:** help text beneath turns Danger. Number steppers are removed.

### Tables
Label-style headers (2.25rem), 2.5rem rows separated by 1px Line rules, numbers right-aligned in mono. The whole row is the target: hover is Surface, selected is Raised with a 6px Oat square before the id. Status cells carry the same square swatch as the chart legend.

### Navigation
- **Landing:** logo left, label-style links right; the link to the terminal is underlined at rest, the in-page links underline on hover and hide below `md`.
- **Terminal tabs:** 2.75rem text tabs on a 1px rule; the active tab has a 2px Oat bottom edge and Oat text, others are Oat 3. Counts follow in mono.

### Notices
A 1px bordered line of 0.8125rem text stating what is wrong and what to do. Informational is Line border with Oat 2 text; a warning is Amber text with a half-strength Amber border; an error is Danger text with a half-strength Danger border.

### Status line
One label-style line: a small square, then facts joined by " / " (network, block, spot, slots). When there is no live state it says so in the same line.

### The symbol
The supplied outlines, with the band free to move. Inside the circle the range is in the pool; slid out along its own 15 degree axis it is reserved for an option. The band enters once on load (700ms, exponential ease-out, 450ms delay) and a two-state label switch beneath it moves it again (700ms).

### Liquidity chart
One bar per tick spacing on a 1px baseline, 1px gaps from `sm`, a dotted Oat vertical line at the price with its mono figure and unit, a four-entry legend, and mono axis figures beneath. On the landing page the followed range lifts 1.5rem off the curve as it turns Amber or Emerald (600ms, exponential ease-out) and the price line slides to its new place (700ms). In the terminal, bars change height and colour in place (200ms), the hovered column is Raised, and the selected slot is underlined in Oat.

## Do's and Don'ts

### Do:
- **Do** keep every corner square and every rule 1px; use a 2px edge only to mark the active or selected thing.
- **Do** put the unit beside every amount, in mono, with tabular lining numerals.
- **Do** group facts as ruled ledgers: term left, value right, a rule above each row.
- **Do** set labels in mono uppercase at 0.6875rem with 0.09em tracking, and join facts with " / ".
- **Do** use Oat for selection, focus and the filled button on dark surfaces, and Aubergine for the same on paper.
- **Do** ship a legend with any chart, and keep Slate, Amber and Emerald to the meanings in the Signal Rule.
- **Do** ease authored motion with `cubic-bezier(0.16, 1, 0.3, 1)` over 600 to 700ms, keep state changes to 150 to 200ms colour transitions, and honour reduced motion.
- **Do** say what is missing or unknown in the same typographic line that would have carried the value.

### Don't:
- **Don't** use Iris outside the brand mark.
- **Don't** add shadows, blur, gradients or rounded corners.
- **Don't** wrap content in cards or stat tiles; rule it.
- **Don't** set the display serif on the terminal, or body copy in mono.
- **Don't** animate anything that is not the band sliding on its axis or a range leaving the curve, beyond short colour transitions and loading placeholders.
- **Don't** redraw the symbol or wordmark; use the supplied files in `public/brand/`, the full signature at 96px or wider.
