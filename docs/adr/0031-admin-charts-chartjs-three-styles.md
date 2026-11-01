# ADR-0031: Admin charts use Chart.js + vue-chartjs in three chart styles; no CSP exception

- **Status:** Accepted
- **Date:** 2026-11-01
- **Deciders:** Product owner; Admin Dashboard and shop analytics wayfinder map (GitHub #344, tickets #346, #352, #355, #360)

## Context

The admin needs charts that are:
- readable;
- touch-friendly;
- correct in RTL `fa` with Jalali labels and in LTR `en`;
- light enough to load on phones.

ADR-0025's production `style-src` allows only hashes, so a library that injects runtime `<style>` tags is blocked. `nuxt dev` does not exercise that policy.

The owner chose three per-admin **Chart styles** (Soft, Glow, Pro), drawn from their own reference images. The admin otherwise uses default shadcn-vue (ADR-0012, ADR-0024).

## Decision

1. **Chart.js 4.6.1 and vue-chartjs 5.3.4**, at exact versions, added with the lockfile by the first slice that draws a chart.
2. **Buckets come from the server** and sit on a **category axis** with `Intl` labels. There is never a Gregorian time scale. The `fa` time axis is mirrored (newest at the left, y-axis on the right).
3. **Canvases draw with `direction: ltr`** so tick labels anchor correctly; the labels stay Persian.
4. **Colours come from named admin CSS variables** per Chart style and per theme. They are re-read, and charts redrawn, when the theme or style changes.
5. **Tooltips are our own HTML tooltips** in the app's locale, and every chart has **View as table**.
6. **One lazy chunk of at most 75 KB gzip** registers only the parts used. Charts are created when they scroll into view, after hydration, and are never server-rendered.
7. **No change to the CSP.**

## Alternatives considered

- **shadcn-vue Charts (Unovis).** It was the research favourite, but a production-build prototype showed its Emotion `<style>` blocked under the CSP, and the charts rendered wrongly. The only working fix was the SHA-256 of the empty string in `style-src`, a site-wide relaxation that would reach the storefront. It also needed RTL workarounds: an LTR box per chart and reversed data for mirroring.
- **ECharts.** About 207 KB, with open RTL bugs.
- **ApexCharts.** A revenue-limited licence and about 226 KB.
- **uPlot.** No donut and no touch support, and it is stale.
- **Hand-rolled SVG.** A permanent in-house charting surface to maintain.

## Consequences

- **Positive:**
  - no security relaxation;
  - native RTL tooltips and touch;
  - one library for every chart type the specs use.
- **Negative / trade-offs:**
  - a canvas needs its colours read from CSS and redrawn on theme or style change, and an LTR canvas for Persian labels;
  - three styles triple the visual test surface: one visual test page per style, in light and dark, in both directions;
  - real touch and a mid-range phone were not tested in the prototypes and are checked in the final verification pass.
- **Revisit when:**
  - a needed chart type outgrows Chart.js;
  - the CSP policy changes;
  - a style is dropped (its admins fall back to Soft).
