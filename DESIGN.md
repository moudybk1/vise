---
name: Vise
description: Options from idle liquidity.
colors:
  canvas: "#0a0b0d"
  surface: "#14161a"
  raised: "#1b1e24"
  line: "#262a32"
  oat: "#f5efe5"
  oat-2: "#b5afa6"
  oat-3: "#8d8880"
  iris: "#9577b8"
  iris-2: "#c4b0de"
  aubergine: "#2f203a"
  ink-2: "#5a4d63"
  rule: "#cdc5cb"
  tick: "#8995a6"
  clamped: "#ffb547"
  itm: "#45c398"
  danger: "#f0705a"
typography:
  display:
    fontFamily: "Tinos, Liberation Serif, Georgia, serif"
    fontSize: "clamp(2.25rem, 4.3vw, 3.875rem)"
    fontWeight: 400
    lineHeight: 1.04
    letterSpacing: "-0.03em"
  headline:
    fontFamily: "Tinos, Liberation Serif, Georgia, serif"
    fontSize: "clamp(2rem, 3.5vw, 3.125rem)"
    fontWeight: 400
    lineHeight: 1.04
    letterSpacing: "-0.03em"
  title:
    fontFamily: "Tinos, Liberation Serif, Georgia, serif"
    fontSize: "2.25rem"
    fontWeight: 400
    lineHeight: 1.04
    letterSpacing: "-0.03em"
  figure:
    fontFamily: "Cousine, Liberation Mono, Consolas, monospace"
    fontSize: "3rem"
    fontWeight: 400
    lineHeight: 1
    letterSpacing: "-0.03em"
    fontFeature: "tnum, lnum"
  lead:
    fontFamily: "Roboto, Arial, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 400
    lineHeight: 1.75rem
  body:
    fontFamily: "Roboto, Arial, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.5rem
  interface:
    fontFamily: "Roboto, Arial, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 500
    lineHeight: 1.25rem
  amount:
    fontFamily: "Cousine, Liberation Mono, Consolas, monospace"
    fontSize: "0.875rem"
    fontWeight: 400
    letterSpacing: "-0.01em"
    fontFeature: "tnum, lnum"
  label:
    fontFamily: "Cousine, Liberation Mono, Consolas, monospace"
    fontSize: "0.6875rem"
    fontWeight: 400
    lineHeight: 1rem
    letterSpacing: "0.09em"
rounded:
  none: "0px"
  pill: "9999px"
spacing:
  gutter-mobile: "20px"
  gutter-tablet: "32px"
  gutter-desktop: "48px"
  section: "80px"
  section-lg: "112px"
  block: "56px"
components:
  button-primary:
    backgroundColor: "{colors.oat}"
    textColor: "{colors.aubergine}"
    rounded: "{rounded.pill}"
    padding: "0 24px"
    height: "48px"
  button-primary-hover:
    backgroundColor: "#ffffff"
    textColor: "{colors.aubergine}"
  button-primary-disabled:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.oat-3}"
  button-secondary:
    textColor: "{colors.oat}"
    rounded: "{rounded.pill}"
    padding: "0 16px"
    height: "36px"
  button-secondary-hover:
    backgroundColor: "{colors.raised}"
  button-quiet:
    textColor: "{colors.oat-2}"
    typography: "{typography.interface}"
  segmented-option-checked:
    backgroundColor: "{colors.raised}"
    textColor: "{colors.oat}"
    rounded: "{rounded.pill}"
    height: "32px"
  tab:
    textColor: "{colors.oat-3}"
    height: "44px"
  tab-selected:
    textColor: "{colors.oat}"
  input-field:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.oat}"
    rounded: "{rounded.none}"
    padding: "0 14px"
    height: "44px"
  row:
    textColor: "{colors.oat}"
    typography: "{typography.amount}"
    padding: "10px 0"
  menu:
    backgroundColor: "{colors.raised}"
    rounded: "{rounded.none}"
    padding: "6px"
  label:
    textColor: "{colors.oat-3}"
    typography: "{typography.label}"
---

# Design System: Vise

## Overview

**Creative North Star: "The Lit Band"**

Vise is a dark instrument with one light in it. The brand symbol, a circle with one band slid out, is the page's light source: when the band is out it glows Iris and throws a beam down the hero; when it slides back the light goes out. Everything else is the night around that light: a near-black canvas, Oat type, 1px rules, and numbers set in a mono face so every amount sits on the same grid.

The system splits what you press from what you read. Controls are soft pills; facts, tables, ledgers and charts are square and ruled. Where a container is needed it is drawn as four corner crop marks rather than a filled card. Density is calm on the landing page (long sections, one idea per section) and working-dense in the terminal (13 to 15px interface type, ruled rows), but both share one world.

Colour carries meaning only twice: Iris is light (where you are, what is selected, what has focus), and the chart signals Slate, Oat, Amber and Emerald are the state of the liquidity. Nothing else is coloured. One section on the landing page turns the ground over to Oat paper with Aubergine ink, so the fixed terms read like a printed sheet.

**Key Characteristics:**
- Canvas ground, Oat text in three steps, 1px Line rules.
- Iris as light only: hero band and beam, first heading line, active rules, selected tab, selection marker, focus ring.
- Pills to press, square rules to read, corner ticks instead of cards.
- Tinos display at -0.03em; Cousine uppercase labels and tabular amounts; Roboto interface.
- One authored entrance (band slides out, light comes on); 150 to 200ms for every state change after that.

## Colors

A near-black instrument palette with one violet light and four signal colours that belong to the chart.

### Primary
- **Iris Light** (iris-2): the lit colour on canvas. First line of every two-line heading, the active step's top rule, the selected tab underline, the selected-slot dot and chart marker, "Yours"/"You" ownership labels, focus outline, text selection and input caret.
- **Iris** (iris): the brand mark's band and the source of the hero beam and the footer glow. Used as light behind things, never as a fill for UI or data.

### Secondary
- **Aubergine** (aubergine): the symbol's circle, the text on every Oat pill, and the ink of the paper section.

### Neutral
- **Canvas** (canvas): page ground everywhere, and the field background inside inputs.
- **Surface** (surface): one step up. The "Three roles" band, the trade panel's fill, a selected table row.
- **Raised** (raised): menus, tooltips, the transaction toast, the checked segment, secondary-button hover, skeletons, disabled primary.
- **Line** (line): every 1px rule, table border, input stroke and the outline of secondary pills.
- **Oat** (oat): primary text and the one filled button. Also the "open slot" bar in charts.
- **Oat Mid** (oat-2): body copy, ledger terms, inactive step titles.
- **Oat Low** (oat-3): labels, units beside amounts, axis text, inactive tabs, default tick colour.
- **Paper Ink Mid** (ink-2) and **Paper Rule** (rule): secondary text and rules on the Oat paper section only.

### Signal (chart and state only)
- **Slate** (tick): pool liquidity on the curve, drawn at 20 to 55% opacity; "In range" swatch.
- **Amber** (clamped): an option is live and its range is held off the curve; also "expired, settle it", warnings and the wrong-network state.
- **Emerald** (itm): in the money, done, confirmed, connected.
- **Ember** (danger): errors and failed transactions only.

### Named Rules
**The Iris Is Light Rule.** Iris and Iris Light mark where the light falls: position, selection, focus, the brand band. They never encode data, never fill a control, and never colour a chart bar.

**The Side Is Not State Rule.** Call and Put are set in neutral Oat. Colour is reserved for what the option is doing (live, in the money, expired), never for which side it is.

**The One Paper Rule.** The landing page has exactly one Oat paper section, the fixed terms. On it, ink is Aubergine, rules are Paper Rule, selection and focus switch to Aubergine.

## Typography

**Display Font:** Tinos (with Liberation Serif, Georgia)
**Body Font:** Roboto (with Arial)
**Label/Mono Font:** Cousine (with Liberation Mono, Consolas)

**Character:** Tinos and Cousine are the metric-compatible twins of the brand kit's Liberation Serif and Liberation Mono, loaded through next/font. A tight, regular-weight serif gives the headings a printed calm; the mono carries every number and label so amounts align like a ledger.

### Hierarchy
- **Display** (400, clamp(2.25rem, 4.3vw, 3.875rem), 1.04, -0.03em, balanced wrap): the hero headline only.
- **Headline** (400, clamp(2rem, 3.5vw, 3.125rem), 1.04, -0.03em): section headings on the landing page, always two lines.
- **Title** (400, 2.25rem): the terminal's pool pair and full-screen states such as "Could not read the pool".
- **Figure** (Cousine 400, 3rem, -0.03em, tabular): the one large number on a panel: the premium, the countdown.
- **Lead** (Roboto 400, 1.0625rem / 1.75rem, Oat Mid, 40 to 60ch): the paragraph under a heading.
- **Body** (Roboto 400, 0.9375rem / 1.5rem): role descriptions, ledger copy, step bodies. Card and step titles use 1.0625rem at 500.
- **Interface** (Roboto 500, 0.8125 to 0.9375rem): buttons, tabs, table text, row terms.
- **Amount** (Cousine 400, 0.875 to 0.9375rem, tabular lining numerals, -0.01em): every number, address, hash, record key and tool name. The unit follows in Oat Low.
- **Label** (Cousine 400, 0.6875rem / 1rem, 0.09em, uppercase, Oat Low): the term above a figure or control, the live network line, footer status.

### Named Rules
**The Lit First Line Rule.** A two-line heading lights its first line in Iris Light and sets the second in Oat. The paper section is the exception: both lines in Aubergine.

**The Unit Beside Rule.** An amount is mono and tabular; its unit sits right after it in Oat Low and regular weight. Never an amount without its unit.

## Layout

**Landing.** A centred shell up to 90rem with 20px gutters on mobile, 32px from sm and 48px from lg. Sections breathe at 80px vertical padding, 112px from lg; blocks inside a section start 56px (64px at lg) under the lead. The hero fills the first viewport minus the header and pins a ruled live-network line to its bottom edge. Content sections favour a 5:7 two-column split at lg (heading or figure left, detail right); the roles band is three columns at lg. The paper section's terms sit in two ruled columns indented one sixth from the left at lg.

**Terminal.** A shell up to 1460px with 16, 24 and 32px gutters. A sticky 56px header carries the logo and the wallet control. Under the pair and its stats, the lifecycle steps run as one row of equal columns at lg; at lg the workspace is a fluid chart-and-tables column beside a 25.5rem trade panel that sticks under the header.

**Responsive behaviour.**
- Below lg the steps collapse to the lit step only, numbered "01 of 04"; done and future steps hide.
- Below lg the trade panel moves ahead of the chart, so the action comes first on a phone.
- The option chain drops columns instead of scrolling: Distance and the row hint show from sm, hide again at lg where the panel takes the width, and return at xl; Earned and Collateral on positions only appear at 2xl; Buyer from md.
- Every horizontal scroller (tab strips, tables) fades its edge only on the side that still has content, driven by its own scroll position.

## Elevation & Depth

Vise has no shadows. Depth is tonal: Canvas, then Surface, then Raised, each separated by a 1px Line rule. The only "glow" is light from the brand: the Iris radial and blurred beam under the hero symbol, a soft Iris radial in one corner of the paper section, and a skewed, blurred Iris wall behind the closing call to action. Overlays (wallet menu, chart tooltip, transaction toast) are Raised with a 1px border and no shadow.

### Named Rules
**The Light Not Lift Rule.** Nothing floats on a shadow. A layer is separated by tone and a rule; brightness comes only from Iris light behind the content.

## Shapes

Two corner values and nothing between: fully round (9999px) for things you press or toggle, square (0px) for everything you read. Pills: primary and secondary buttons, the segmented track and its options, the wallet chip, status dots and swatch-dots. Square: inputs, tables, notices, menus, tooltips, ledgers, chart bars, legend swatches. Frames are drawn as four 9px corner crop marks (1px, Oat Low by default) instead of a box; a frame may carry a Surface fill when it holds the trade panel. Rules are always 1px, except the 2px tab underline and the 3px selection marker under a chart bar.

## Components

### Buttons
Soft, quiet pills with one exception that is loud.
- **Shape:** fully round (9999px).
- **Primary:** Oat fill, Aubergine text, Roboto 500 at 0.9375rem, 48px tall, full width inside a panel. Hover brightens to white; press nudges down 1px; disabled drops to Raised with Oat Low text. One per screen.
- **Secondary:** 36px, transparent with a 1px Line outline, Oat text at 0.8125rem. Hover lifts the outline to Oat Low and fills Raised.
- **Quiet:** text only, Oat Mid, brightens to Oat on hover.
- **Text link:** Oat with an Oat Low underline (1px, 0.25em offset) that brightens to Oat on hover.
- **Transitions:** colour only, 200ms.

### Segmented control
A 1px Line pill track with 4px padding holding 32px pill options. The checked option fills Raised with Oat text; others are Oat Low and brighten on hover. Used for expiry, side, and the hero's band-state toggle.

### Tabs
Text tabs 44px tall over a 1px Line baseline, 24px apart. Inactive tabs are Oat Low; the open tab is Oat with a 2px Iris Light underline. A count can sit beside a tab in mono Oat Low. The strip scrolls horizontally with edge fades rather than wrapping.

### Rows and ledgers
One ruled fact per row: term left in Oat Mid (0.8125rem), amount right in mono Oat, 10px vertical padding, 1px Line above. An optional note sits right-aligned under it in Oat Low. Ledgers close with a bottom rule.

### Inputs / Fields
- **Style:** square, 44px, Canvas fill, 1px Line stroke, mono Oat text at 0.9375rem, Oat Low placeholder, the unit pinned inside the right edge.
- **Hover / Focus:** stroke lifts to Oat Low on hover and turns Iris Light on focus; the caret is Iris Light.
- **Error:** stroke turns Ember when invalid.
- **Slider:** a 1px Line track with a 14px Oat thumb ringed in Surface.

### Badges and status
Mono uppercase labels. Neutral is Oat Low; Call and Put are Oat. Status tones (Emerald, Amber, Ember) carry a 6px dot before the text. Ownership ("Yours", "You") is Iris Light.

### Notices
Square, 1px border, 14px by 10px padding, 0.8125rem text. Info is Line with Oat Mid text; warn is Amber at half-opacity border with Amber text; error is Ember and announced as an alert.

### Navigation
Landing header: 64px, three columns: on-page links (Oat Mid, 0.875rem, hidden below md), the centred logo (left-aligned below md), the "Open the terminal" pill right. Terminal header: 56px, sticky, Canvas with a bottom rule, logo left and the wallet control right. The wallet menu is a square Raised panel with 40px rows.

### Lifecycle steps
A numbered row of steps, each a button with a 1px top rule. Done steps show an Emerald "Done" badge; the next step's rule and number light Iris Light and it shows a one-line hint of what to press. Below lg only the lit step shows, with "of 04".

### Liquidity histogram
Bars stacked by state over a 1px baseline: Slate for pool liquidity, Oat for an open Vise slot, Amber for a live option, Emerald for in the money. A dashed Oat spot line with a mono "Spot" label; the selected slot gets a 3px Iris Light marker beneath and its strike labelled in Iris Light on the side away from spot. A legend of square swatches sits top right; the tooltip is a square Raised box.

### Hero symbol
The brand kit's own outlines: Aubergine halves and an Iris band. Lit, the band carries an Iris-to-pale gradient, a blurred halo and a beam cast down the page; unlit, it slides back into the circle and the light fades out over 700ms with the expo ease. On load the band slides out once and the light comes on with it.

## Do's and Don'ts

### Do:
- **Do** set every amount, address and hash in Cousine with tabular lining numerals, unit beside it in Oat Low.
- **Do** light the first line of a two-line heading in Iris Light and leave the second in Oat.
- **Do** make things you press pills (9999px) and things you read square (0px) and ruled (1px Line).
- **Do** frame a group with corner ticks (9px, 1px) instead of a filled, bordered card.
- **Do** keep state transitions to 150 to 200ms colour changes; reserve 300 to 700ms with the expo ease for chart bars and the hero band.
- **Do** honour reduced motion: entrances and transitions collapse to near zero and smooth scrolling turns off.
- **Do** drop table columns at narrow widths rather than forcing a horizontal scroll; where a scroller is unavoidable, fade only the side that still has content.

### Don't:
- **Don't** use Iris or Iris Light for chart data, button fills or decoration; it is light and position only.
- **Don't** colour Call and Put differently; colour is for state.
- **Don't** add drop shadows; separate layers with tone and a 1px rule.
- **Don't** use any radius other than 0 or full.
- **Don't** add a second Oat paper section or put canvas-world Iris on the paper.
- **Don't** add uppercase eyebrow labels above headings; mono labels name a figure or control, never introduce a section.
- **Don't** add a second authored entrance; the band and its light are the only one.
