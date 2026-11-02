# admin-analytics

## Scope

Phase: **v1**. This feature is included in the first release.

Covers shop analytics in the admin:
- the v1 **Metrics**, their exact definitions and the moment that dates each one;
- the **Business calendar** time rules: days, weeks, months, ranges, buckets and comparisons;
- how metrics are computed, cached and refreshed;
- the **chart rules** and the three **Chart styles**;
- the **Reports** page (`/admin/reports`, `/en/admin/reports`; nav key `reports`, page permission `view-analytics`);
- the **analytics strip** pattern on admin pages, and which strip each page shows;
- the `/api/v1/admin/analytics/*` API.

The Dashboard, its modules, the Dashboard layout and the Chart style picker are specified in `.specs/admin-dashboard/spec.md`. That spec reuses the metric definitions, time rules, computation and chart rules below.

The address province list that sales by province depends on is specified in `.specs/profile/spec.md` ("Saved addresses") and `shared/constants/provinces.ts`.

Source decisions: wayfinder map *Admin Dashboard and shop analytics* (GitHub #344), tickets #345 to #360. Decision record: `.specs/decision-log.md` ("Admin Dashboard and shop analytics").

## Purpose

Give admins honest, comparable numbers about the shop from data it already stores. Every number has exactly one definition, the same in every language and on every page. The numbers are fast enough to read on a phone, and nothing new is collected about visitors.

## Terms

The glossary terms come from `CONTEXT.md`, section "Dashboard and analytics":
- **Metric**
- **Report**
- **Net sales**
- **Reversal**
- **Business calendar**
- **Chart style**
- **Dashboard module**
- **Needs attention**

Terms used only in this spec:
- **Unit**: one thing that fetches and shows metrics as a single request. A unit is a Dashboard module, a Report or a page strip.
- **Now metric**: a metric that describes the present moment. It ignores the range, is labelled "now", has no comparison, and is never cached.
- **Period metric**: a metric computed over a date range and compared with the previous period.
- **Bucket**: one point on a trend chart (a day, week or month). The server returns each bucket with its Tehran-day bounds and a `partial` flag.

## Requirements

### Requirement: Data sources and privacy

V1 analytics MUST use only first-party data the shop already stores:
- orders, order items and state history;
- payment intents and attempts, and reconciliation cases;
- refunds and cancellation requests;
- users;
- reviews and favorites;
- the wallet ledger and holds;
- discount codes, reservations and Promotions.

Analytics MUST NOT:
- add visitor tracking;
- add a third-party analytics service;
- add a time-series or OLAP database;
- add a new container or service, or a job queue;
- read `catalog_events`.

Perfume views, view-to-purchase and top searches wait for view recording, which isn't built yet. No metric shows top customers. No metric is based on stock, and no stock metric may be added.

### Requirement: Metric definitions

Every metric has **one definition**, written once in a server metric module and reused by every module, report and strip that shows it. Money is integer Toman. Each figure is dated by the moment named in its row, using the Tehran day of that moment.

**Sales**

| Metric | Definition | Dated by |
|---|---|---|
| **Paid amount** | Sum of `payable_total_toman` of orders whose `paid_at` falls in the range. The amount is the full payable total, whether paid from the wallet, the bank or both. | order paid |
| **Reversals** | Sum of `payable_total_toman` of orders that had a `paid_at` and reached `cancelled`. Each is dated by the `order_state_history` row that moved it to `cancelled`. Completing the refund later changes nothing. | order cancelled |
| **Net sales** | Paid amount minus Reversals of the same range. It may be negative for a day. It is the only figure called "Net sales". | both, as above |
| Paid orders | Count of orders paid in the range. Reversed orders are not subtracted. | order paid |
| Reversed orders | Count of the orders in Reversals. | order cancelled |
| Average order value | Paid amount ÷ Paid orders. A later cancellation never changes it. "—" when no orders were paid. | order paid |
| Sales split | Net sales split into merchandise (`merchandise_subtotal_toman − discount_toman`), delivery (`delivery_charge_toman`) and gift wrap (`gift_wrap_fee_toman`). Reversals are split the same way. | as Net sales |
| Free-delivery share | Paid orders with `delivery_charge_toman = 0` ÷ Paid orders. | order paid |
| Gift-wrap attach rate | Paid orders with gift wrap ÷ Paid orders. | order paid |
| Bottles sold | Quantities in orders paid in the range, minus quantities in orders reversed in the range. | paid / cancelled |
| Sales by bottle size | Net sales of merchandise and Bottles sold, grouped by the order item's size. | paid / cancelled |
| Sales by brand | The same, grouped by the perfume's **current** brand. There is no brand snapshot; the report footnote says so. | paid / cancelled |
| Sales by province | Net sales and Paid orders grouped by the order's delivery province key (the active destination). Shows provinces with sales, highest first, then a last line "N provinces with no sales in this range" that expands to list them. Always a table. | paid / cancelled |

**Orders and fulfilment**

| Metric | Definition | Dated by |
|---|---|---|
| Payment completion rate | Orders that became paid ÷ (paid + expired + cancelled before payment), for orders created in the range. Orders still `pending_payment` are excluded. | order created |
| Orders in each status | Count of orders per state, now. | now |
| Oldest unprocessed paid order | Age of the oldest order in state `paid`, now. | now |
| Time to ship | Median hours from `paid_at` to the `shipped` state change, for orders shipped in the range. The 90th percentile appears in the Orders and fulfilment report only. | order shipped |

**Customers**

| Metric | Definition | Dated by |
|---|---|---|
| New accounts | Accounts created, including admin-created accounts and admins. | account created |
| Account totals | All, disabled and admins, now. | now |
| New customers | Users whose first-ever paid order was paid in the range. | order paid |
| Returning-customer rate | Buyers in the range who had an earlier paid order ÷ buyers in the range. | order paid |

**Catalog**

| Metric | Definition | Dated by |
|---|---|---|
| Perfume counts | Published, draft, archived and unavailable, now. | now |
| Top perfumes | Bottles sold per perfume, as defined above, with Toman, under the perfume's current name. Archived perfumes are marked. | paid / cancelled |
| Perfumes sold | Count of distinct perfumes with Bottles sold > 0. | paid / cancelled |
| Perfumes with no sales | Published perfumes with no bottle in an order paid in the last 90 days, excluding perfumes first published less than 90 days ago. Unavailable ones are labelled. It is never called "dead stock". | fixed 90-day window |
| Favorites | Most favorited perfumes (current favorites), and favorites added per bucket. | favorite created |

**Payments**

| Metric | Definition | Dated by |
|---|---|---|
| Gateway success rate | Succeeded ÷ finished bank-gateway attempts, where an abandoned attempt counts as failed. Superseded and still-open attempts are excluded. Split into orders and wallet top-ups. | attempt finished |
| Failure codes | Finished failed attempts grouped by provider code. | attempt finished |
| Payments needing review | Open reconciliation cases of the needs-review kinds, now, and the oldest one's age. | now |
| Manual returns | Count and Toman of reconciliation cases resolved as `manual_return`. They are never added to refunds. | return confirmed |

**Wallet** (these flows are never added together as "cash")

| Metric | Definition | Dated by |
|---|---|---|
| Money owed | Sum of posted wallet balances, with the held part shown separately, now. | now |
| Top-ups | Sum of top-up credits (`topup_credit` and `late_topup_credit`). | ledger entry created |
| Spent on orders | Sum of wallet debits for orders. | ledger entry created |
| Refunds to wallet | Sum of refund credits to wallets. | ledger entry created |
| Admin adjustments | Credits and debits shown separately. | ledger entry created |

**Discounts and promotions**

| Metric | Definition | Dated by |
|---|---|---|
| Per code | Paid redemptions, sales (payable total of those orders) and discount given. | order paid |
| Discount given | Sum of `discount_toman` of paid orders. | order paid |
| Discount cost share | Discount given ÷ (merchandise subtotal of paid orders). | order paid |
| Orders with a code | Paid orders with a code ÷ Paid orders. | order paid |
| Per promotion | Bottles, line revenue and savings of order items under it. | order paid |
| Promotion savings | Sum of `promotion_savings_toman` of paid orders. | order paid |

**Cancellations and refunds**

| Metric | Definition | Dated by |
|---|---|---|
| Cancellation requests | Requests created, total and by reason. | request created |
| Pending requests | Pending requests and the oldest one's age, now. | now |
| Cancelled-after-payment rate | Reversed orders ÷ Paid orders of the range. | paid / cancelled |
| Refunds pending | Count and Toman of paid orders now `cancelled` and not `refunded`, including "N waiting for bank details". | now |
| Refunds completed | Count and Toman by method (wallet, bank transfer), dated by the completion the admin recorded, not the bank transfer date. | refund completed |

**Reviews**

| Metric | Definition | Dated by |
|---|---|---|
| Moderation queue | Pending reviews, now, and the oldest one's age. | now |
| Average ranking | Average ranking of verified, not hidden reviews, always shown with its count. | review verified |
| Low rankings | The latest 5 verified reviews ranked 1 or 2. | review verified |

The Now metrics are:
- the Needs attention counts;
- orders in each status;
- the oldest unprocessed order;
- payments needing review;
- refunds pending;
- money owed;
- perfume counts;
- account totals;
- the moderation queue;
- pending requests.

"Perfumes with no sales" keeps its fixed 90-day window.

#### Scenario: A paid order is cancelled the next day

- **GIVEN** an order of 2,000,000 Toman paid on 10 Aban and cancelled on 11 Aban
- **WHEN** an admin views Net sales by day
- **THEN** 10 Aban shows +2,000,000, 11 Aban shows −2,000,000, and 10 Aban's value never changes afterwards

#### Scenario: Completing the refund does not touch Net sales

- **GIVEN** the cancelled order above
- **WHEN** its refund is completed on 15 Aban
- **THEN** Net sales for 15 Aban is unchanged, and Refunds completed for 15 Aban counts it

#### Scenario: A rate with no denominator

- **GIVEN** no payment attempt finished in the range
- **WHEN** the gateway success rate is shown
- **THEN** it shows "—" and "No payments yet", never 0%

### Requirement: Business calendar and ranges

- **Day:** 00:00 to 24:00 Asia/Tehran, whatever the browser's timezone. "Today" is the current Tehran day.
- **One calendar in both languages:** Saturday-to-Friday weeks, Jalali months, and years starting at Nowruz. Labels follow the language:
  - `fa` shows Jalali, for example «آبان ۱۴۰۵»;
  - `en` shows the Gregorian date range of the same period, for example "Oct 23 – Nov 21, 2026".

  The same report gives the same numbers in either language.
- **Presets:**

  | Group | Presets |
  |---|---|
  | Rolling | Today, Yesterday, Last 7 / 30 / 90 days |
  | Calendar | This week, This month, Last month, This year (from Nowruz) |
  | Other | Custom |

  Rolling presets include today so far: "Last 7 days" is today plus the 6 days before it. The Reports page opens on Last 30 days.
- **Custom:**
  - at most **2 years**;
  - not before the shop's first order (or its first account when there are no orders);
  - not after today.
- **Buckets:**
  - **Automatic:** daily up to 31 days, weekly from 32 to 180 days, monthly beyond that.
  - **On the Reports page**, the admin may switch to another size that suits the range: daily up to 92 days, weekly from 2 weeks, monthly from 2 months.
  - **Partial buckets:** a bucket cut off by the range or not finished yet is `partial`. It is drawn hatched, and its tooltip says "so far".
- **Comparison with the previous period:**

  | Range | Compared with |
  |---|---|
  | Rolling presets and Today | The same window moved back by its length, down to the same clock time ("Today" vs "yesterday until now") |
  | Calendar presets | The same elapsed part of the previous Jalali week, month or year, up to the same time. When the previous month is shorter, the comparison stops at its last day. |
  | Last month | The whole month before it |
  | Custom | The same number of days immediately before |

  How a change is shown:
  - a % with an arrow and a colour;
  - previous 0 and current non-zero: "New" with no %;
  - both 0: "—";
  - rates: the change is in percentage points;
  - no year-over-year comparison in v1.
- **URL:**
  - presets stay relative (`?range=last-30-days`);
  - custom ranges are Tehran days as Gregorian ISO dates (`?from=YYYY-MM-DD&to=YYYY-MM-DD`);
  - `&by=day|week|month` appears only when the admin changed the bucket size;
  - `&compare=0` appears only when comparison is off.

  Invalid or unknown values fall back to the default without an error.
- **Range keys:** the range preset keys are shared by the Reports URL, the Dashboard module ranges and the API: `today`, `yesterday`, `last-7-days`, `last-30-days`, `last-90-days`, `this-week`, `this-month`, `last-month`, `this-year`.

#### Scenario: Comparing today

- **GIVEN** it is 14:05 Tehran time
- **WHEN** Net sales for Today is shown
- **THEN** it is compared with yesterday from 00:00 to 14:05

#### Scenario: The same numbers in both languages

- **GIVEN** an admin viewing This month in `fa`
- **WHEN** they switch to `en`
- **THEN** every number is identical, and the period label shows the Gregorian dates of the same Jalali month

#### Scenario: A custom range that is too long

- **GIVEN** an admin enters From and To more than 2 years apart
- **WHEN** they apply it
- **THEN** the range is not applied and the field says "Up to 2 years, ending today at the latest."

### Requirement: Computation, caching and freshness

- **Live computation:** every v1 metric is computed live from the base tables. There are no rollup tables in v1 (ADR-0030).
- **New indexes:** the build adds `order_state_history (to_state, created_at)` and `payment_attempts (redirected_at)`. Other indexes are added only when measurement needs them.
- **Server cache:** in-process, keyed by unit + range + bucket. **Permission is checked before the cache is read.** Results never depend on the admin beyond permission, so admins share entries.

  | Data | Cached for |
  |---|---|
  | A range that includes today | 60 s |
  | A range that ended before today | 1 h |
  | Now metrics | never cached |

  Writes don't invalidate the cache; only the TTL expires entries.
- **Statement timeout:** every analytics query runs under a 5 s statement timeout (a dedicated analytics connection pool opened with `statement_timeout = 5s`; a unit's independent queries run in parallel, ADR-0030). A timeout fails only that unit, which shows "Couldn't load" and Retry; the rest of the page renders.
- **Response shape:** one GET per unit returns a fixed, Zod-validated response:
  - numbers;
  - buckets with their Tehran-day bounds and `partial` flag;
  - comparison values.

  It never returns raw rows for the browser to add up. `SUM` results are cast to integers in the repository.
- **Client refresh:**
  - Vue Query `staleTime` is 60 s, with a refetch when the tab regains focus. There is **no interval polling**.
  - A mutation that changes a queue invalidates the affected units and the nav counts.
  - Every unit shows "Updated HH:MM" (Tehran time, locale digits) and a **Refresh** button that refetches. Refresh does not bypass the server cache.
- **Performance budget:** each unit answers in **≤ 300 ms p95** at the planned scale:
  - 3 years of data;
  - 300 paid orders a day;
  - 200k users;
  - about 2k perfumes.

  A seed script that generates this volume and `EXPLAIN ANALYZE` of the heaviest queries check it in the effort's final verification pass, not in CI. If the budget is missed:
  1. add an index first;
  2. then add an append-only, event-dated `sales_daily` rollup on the worker's hourly branch, amending ADR-0030.

#### Scenario: One unit times out

- **GIVEN** the Products report's query exceeds 5 s
- **WHEN** the Reports page shows it
- **THEN** that report shows "Couldn't load this report" with Retry, and the page and its toolbar stay usable

#### Scenario: Permission comes before the cache

- **GIVEN** a cached Sales report entry exists
- **WHEN** an admin without `view-orders` requests it
- **THEN** the answer is `403` and the cached entry is not read

### Requirement: Chart library and base chart rules

Charts use **Chart.js 4.6.1 and vue-chartjs 5.3.4**, pinned to exact versions (ADR-0031). The production CSP is not changed.

**Drawing**
- Buckets come from the server and are drawn on a **category axis** with `Intl` labels (Jalali in `fa`). Never a Gregorian time scale.
- **The time axis in `fa` is mirrored:** newest at the left, y-axis on the right. In `en` it runs left to right.
- Chart canvases use `direction: ltr` so tick labels anchor correctly; the labels stay Persian.
- The y-axis starts at **zero**.

**Chart type by data shape**

| Data | Chart | Limits |
|---|---|---|
| Sum per bucket | bars | ≤ 92 buckets |
| Rate over time | line | — |
| Compact trend inside a figure | sparkline (a line with a fading fill) | no axes, no tooltip |
| This period vs previous | the previous period as a pale bar beside or behind the current one | never a second axis |
| Parts of a whole now | donut | ≤ 5 parts, otherwise ranked bars |
| Ranking | ranked horizontal bars or progress bars | 5 in a module, 10 in a report |
| One rate | ring | — |

Provinces stay a table. Never used: pies, dual y-axes, 3D, radar, stacked areas, log scales, or more than two series on one chart (the three-part order-status stack is the one exception).

**Numbers**
- Axis ticks are compact («۴۸ میلیون» / "48M"). Tooltips and tables show the full value with Toman.
- The unit (such as Toman) appears once, in the header, not on every tick.
- Percentages have at most one decimal.
- `fa` uses Persian digits, «٫» as the decimal separator and «٬» as the thousands separator.

**Interaction and accessibility**
- **Tooltips:** our own HTML tooltips, formatted with the app's locale, never the browser's or the library's.
- **Touch:** a tap shows a tooltip that stays until a tap elsewhere; a horizontal drag moves it along the buckets. Nothing is available only on hover.
- **Keyboard and screen readers:**
  - every chart is focusable and has a one-line spoken summary, such as "Net sales, last 30 days: total 1.48 billion Toman, highest Oct 28";
  - Left and Right move the tooltip bucket by bucket in visual direction;
  - Escape hides it.
- **View as table** on every chart shows the same data, and is the full alternative.
- **Contrast:** marks keep at least 3:1 against the card. Up and down are shown by sign and arrow, never by colour alone.

**Small screens**
- Module charts are at least 160 px tall, sparklines at least 40 px.
- Axis labels never tilt; there are at most 6 labels on phones.
- Bars are at least 3 px wide.
- Donut legends go below the donut on phones.

**States**
- Loading: a skeleton in the chart's shape.
- A range of all zeros: the axes with a flat zero line and a note, such as "No sales in this range yet".
- Error: the unit's "Couldn't load" with Retry.

**Motion**
- Motion plays once, on first draw and on a range change.
- A background refetch (on focus or after an invalidation) updates the chart in place without replaying it.
- Under `prefers-reduced-motion`, charts appear in their final state.
- There are no looping animations.

**Performance**
- Chart.js, vue-chartjs and our helpers form **one lazy chunk of at most 75 KB gzip** that registers only the parts used. It loads only on admin pages that draw charts.
- A chart is created only when it scrolls into view.
- A chart draws within **100 ms** of its data arriving on a mid-range phone, checked in the final verification pass.
- Charts render after hydration; no chart is server-rendered.
- Per-chart sizes and animation delays are set by script or classes, **never by server-rendered `style="…"` attributes** (ADR-0025).

#### Scenario: Persian time axis

- **GIVEN** an admin in `fa`
- **WHEN** a daily Net sales chart draws
- **THEN** the newest day is at the left, the y-axis is on the right, labels are Jalali with Persian digits, and the tick labels do not overlap the plot

#### Scenario: Touch tooltip

- **GIVEN** a phone
- **WHEN** the admin taps a bar and drags sideways
- **THEN** the tooltip appears and follows the drag bucket by bucket, and stays after the finger lifts until a tap elsewhere

#### Scenario: Keyboard

- **GIVEN** a chart has focus
- **WHEN** the admin presses Left in `fa`
- **THEN** the tooltip moves to the next newer bucket and its value is announced; Escape hides it

### Requirement: Chart styles

Every admin chart is drawn in the admin's own **Chart style**: **Soft** (the default), **Glow** or **Pro**.

- **Where it applies:** Dashboard modules, Reports, analytics strips, and the chart-like parts of modules (change pills, sparklines, progress bars, rings).
- **Where it's chosen:** the picker and its storage are in `.specs/admin-dashboard/spec.md`. Reports and strips have no picker; they follow the admin's choice.
- **What never changes between styles:** data, tables, View as table, the meaning of up and down, and the direction of the time axis.
- **The rest of the admin UI** stays default shadcn (ADR-0012).

| Style | Look (from the owner's references) |
|---|---|
| **Soft** | pill bars with a pale previous-period bar; stacked pill columns; a gapped donut with floating % badges; fading sparklines; progress-bar rankings; bars with a dashed average; big figures with a change line |
| **Glow** | bars fading into the card, with out-of-focus buckets dimmed; a progress bar and status pill; gradient rings; capsule bars; a gradient line with a soft glow (the glow in dark only) |
| **Pro** | ticker figures with small red/green lines; thin up/down bars over dim order-count bars; tables with micro bars; thin rings |

- **Completeness:** each style defines every chart type above, in light and dark and in `fa` and `en`, under the same chart rules.
- **Colours:** named admin CSS variables per style and theme, never raw values in components.
- **Redraws:** canvas colours are re-read when the theme or the style changes. Datasets built in cached computeds must depend on that change.
- **Reference images:** the owner's references stay on the throwaway branch `prototype/admin-chart-style` (`docs/prototype-refs/`). The build re-derives tokens from them, not from the prototype's raw values.

#### Scenario: Switching theme redraws in the same style

- **GIVEN** an admin on Glow in light mode
- **WHEN** they switch to dark
- **THEN** every chart redraws with Glow's dark colours, and no stale light colour remains

### Requirement: Reports page layout

`/admin/reports` shows the Reports the admin may open, one at a time, chosen by `?report=`.

**Layout**
- **≥ 1024 px (`lg`):** a **side list** of reports (icon and name; the current one has `aria-current="page"`), with the report beside it: its title, the toolbar and its content.
- **< 1024 px:** **tabs** across the top that scroll sideways replace the side list.

**Toolbar** (shared by every report)
- Range presets and **Custom** (From and To from the shared date control, Jalali in `fa`), with the resolved dates shown beside it.
- **Bucket:** Daily / Weekly / Monthly, offering only sizes that suit the range; automatic by default.
- **Compare with previous period:** on by default. Turning it off hides only the previous-period bars or line; headline changes always show.
- "Updated HH:MM" and Refresh.
- Range, bucket and comparison live in the URL and **carry over when switching reports**.

**Each report, in this order**
1. **4 headline figures** with their change. Now figures carry a "now" badge and no change. A figure that matches an admin list links to it, already filtered.
2. **The main chart**, with the previous period, the hatched unfinished bucket and the Table view.
3. **Breakdowns:**
   - tables with drill-down links that open admin lists already filtered;
   - ranked bars and donuts;
   - footnotes where a definition needs one ("each perfume's current brand", "N provinces with no sales").

**Phones**
- The headline figures form a 2 × 2 grid.
- The chart legend goes below the chart.
- Breakdown tables scroll sideways inside their card.

**States**
- Loading: skeletons in each block's shape.
- Error: "Couldn't load this report" with Retry, for that report.
- Fresh shop:
  - figures show 0;
  - rates and changes show "—";
  - lists say "Nothing in this range yet";
  - the chart is flat, with "No data in this range yet".

**Requests:** each report is one request, and its charts load only when shown.

#### Scenario: Switching reports keeps the range

- **GIVEN** the Sales report with `?range=last-90-days&by=week`
- **WHEN** the admin opens the Products report
- **THEN** the URL is `?report=products&range=last-90-days&by=week` and the Products report uses that range and bucket

#### Scenario: Phone

- **GIVEN** a 390 px wide screen
- **WHEN** the admin opens Reports
- **THEN** the reports are tabs that scroll sideways, the figures are 2 × 2, and tables scroll sideways inside their cards

### Requirement: Report contents

| Report | Headline figures | Main chart | Breakdowns |
|---|---|---|---|
| **Sales** | Net sales · Paid orders · Average order value · Reversed orders | Net sales per bucket (bars; negative allowed), paid orders in the tooltip | From paid to net sales (paid → reversals → net; merchandise / delivery / gift wrap), with Reversals linking to Orders in state Cancelled · Sales by bottle size (donut) · Sales by brand (ranked, footnote "each perfume's current brand") · Sales by province (table) |
| **Products** | Bottles sold · Perfumes sold · Published perfumes (now) · Perfumes with no sales (90 days) | Bottles sold per bucket | Top perfumes (10; bottles and Toman; rows link to the product page with `view-products`) · Most favorited (ranked) · Perfumes with no sales (list, linking to the product page) · Perfume counts (now) |
| **Customers** | New accounts (links to Users) · New customers · Returning-customer rate · All accounts (now) | New accounts per bucket | Accounts now (all, disabled → Users filtered to disabled, admins) · New customers per bucket |
| **Orders & fulfilment** | Payment completion rate · Median time to ship · 90th percentile to ship · Oldest unprocessed (now; links to Orders in state Paid) | Paid orders per bucket | Orders in each status now (each row links to Orders filtered to that state) · Payment completion per bucket (line) |
| **Payments** | Gateway success · orders · Gateway success · top-ups · Payments needing review (now; links to Payment reconciliation) · Manual returns (count and Toman) | Gateway success rate per bucket (line) | Failure codes (table) · Gateway success split by orders and top-ups |
| **Cancellations & refunds** | Cancellation requests (links to the Cancellation requests page) · Cancelled-after-payment rate · Refunds pending (now; Toman; links to Orders, Needs action, Refund pending) · Refunds completed | Cancellation requests per bucket | Requests by reason (ranked) · Refunds completed by method (donut) · Refunds pending, including those waiting for bank details |
| **Wallet** | Money owed (now; links to Wallets) · Held (now) · Top-ups · Spent on orders | Top-ups and wallet spent per bucket (two bar series) | Flows (never added together): top-ups, spent on orders, refunds to wallet, admin credits, admin debits |
| **Discounts & promotions** | Discount given · Discount cost share · Orders with a code · Promotion savings | Discount given per bucket | Per code (paid redemptions, sales, discount given; each links to its code) · Per promotion (bottles, line revenue, savings; each links to its promotion) |

There is no Reviews report.

### Requirement: Reports permissions

- **Permission:** a new key, **`view-analytics`** ("View reports" / «مشاهدهٔ گزارش‌ها»), opens the page.

  | Report | Also needs |
  |---|---|
  | Sales, Products, Orders & fulfilment, Payments | `view-orders` |
  | Customers | `view-users` |
  | Cancellations & refunds | `review-cancellation-requests` |
  | Wallet | `view-wallet-transactions` |
  | Discounts & promotions | `manage-discounts` |

- **Without `view-analytics`**, the page is the admin 404 and the API answers `403`.
- **Only reports the admin may open** are listed. An unknown or forbidden `?report=` falls back to the first report they may open. With `view-analytics` but no report, the page shows "Your role can't open any report." The API answers `403` for a forbidden report.
- **In the permission catalogue:** `view-analytics` has no prerequisite. It is given to **no default role**; the super role holds it because it holds every key, and the next seed grants it.
- **Drill-down links** appear only when the admin can open the target page; otherwise the label is plain text.

#### Scenario: Analytics without wallet access

- **GIVEN** an admin with `view-analytics` and `view-orders` but not `view-wallet-transactions`
- **WHEN** they open `/admin/reports?report=wallet`
- **THEN** the page shows the Sales report, the Wallet report is not in the list, and `GET /api/v1/admin/analytics/reports/wallet` answers `403`

#### Scenario: No analytics permission

- **GIVEN** an admin without `view-analytics`
- **WHEN** they open `/admin/reports`
- **THEN** they get the admin 404, and the Reports item is not in the menu

### Requirement: Analytics strips on admin pages

An **analytics strip** is a row of **up to 4 figures** under a page's header, above its toolbar and table.

**Look**
- Each figure is a number with its change, or with a sparkline, drawn in the admin's Chart style.
- Each strip has a **fixed window**, labelled on it ("Last 30 days", "Now", "Today"). It never follows the table's search or filters.
- **Open report** appears when the admin can open the matching report.
- **Phones:** the strip folds into an "Insights" row, closed by default. Whether it is open is remembered per browser in `localStorage`, as a convenience only.

**States**
- The strip is hidden on the page's empty state ("No orders yet").
- It uses the same loading, error and no-data states as a Dashboard module (`.specs/admin-dashboard/spec.md`, "Module states"): a skeleton in its shape, "Couldn't load" with Retry for the strip only, 0 with "—" for changes, and "—" for a rate with no denominator.
- It shows "Updated HH:MM" and Refresh.

**Permissions**
- A strip needs only the **page's own permission**, not `view-analytics`.
- A figure that draws on other data also needs that data's key. Without it, that figure is left out and the rest of the strip stays.

**Requests:** one GET per strip.

| Page (permission) | Figures | Window |
|---|---|---|
| Users (`view-users`) | New accounts (sparkline + change) · Total accounts · Disabled · Admins | 30 days; totals now |
| Orders (`view-orders`) | Net sales today (vs yesterday at the same time) · Paid orders today · Awaiting processing (now) · Median hours paid → shipped | today; median 30 days |
| Products list (`view-products`) | Published · Draft · Unavailable (now) · Perfumes with no sales (needs `view-orders`) | now; 90-day rule |
| Product edit (`view-products`) | Bottles sold (sparkline; `view-orders`) · Net sales from it (`view-orders`) · Favorites (now) · Average ranking with its count (all time) | 30 days |
| Cancellation requests (`review-cancellation-requests`) | Pending with oldest age (now) · Requests · Top reason · Cancelled-after-payment rate | now; 30 days |
| Payment reconciliation (`view-payment-reconciliation`) | Needs review with oldest age (now) · Manual returns: count and Toman | now; 30 days |
| Wallets (`view-wallets`) | Total balance · Total on hold (now) · Top-ups · Wallet spent on orders (both need `view-wallet-transactions`) | now; 30 days |
| Discounts list (`manage-discounts`) | Discount given · Share of orders with a code · Promotion savings | 30 days |
| Discount code page (`manage-discounts`) | Paid redemptions · Sales with this code · Discount given | since created |
| Promotion page (`manage-discounts`) | Bottles sold under it · Line revenue · Savings given | since it started |
| Reviews (`moderate-reviews`) | Pending with oldest age (now) · Average ranking with count (all time) · Low rankings (1–2) | now; 30 days |

No other page has a strip.

**Record strips and reports:** the Product, Discount code and Promotion strips are about one record and take its `id` (404 when it is missing or unknown). The Discount code and Promotion pages are their Edit dialogs, so their strips sit at the top of those dialogs. Reviews has no matching report, so its strip has no "Open report". A figure with a "since" or "all time" window, a "now" figure, a rate, an average ranking and a reason show no change.

**Clickable figures:** a figure that matches a filter on its own page applies that filter when clicked. For example:
- Awaiting processing opens Orders in state Paid;
- Disabled opens Users filtered to disabled;
- Pending opens the Reviews pending queue.

Other figures are not clickable. Where a page lacks the filter, the figure stays plain until that page's spec adds it.

#### Scenario: Strip ignores the table filters

- **GIVEN** the Orders page filtered to state Shipped and searched for a phone number
- **WHEN** the strip renders
- **THEN** it still shows today's Net sales and Paid orders for the whole shop, labelled "Today"

#### Scenario: Figure without its data key

- **GIVEN** an admin with `view-wallets` but not `view-wallet-transactions`
- **WHEN** they open Wallets
- **THEN** the strip shows Total balance and Total on hold only

### Requirement: Localization

Every label, number, date, period name and tooltip follows the URL locale (`.specs/localization/spec.md`):
- `fa` uses Persian digits, Jalali labels and «تومان»;
- `en` uses Western digits, Gregorian dates and "Toman".

Spoken chart summaries and live-region announcements are in the admin's language. Strings not quoted in this spec are drafts listed in `i18n/unapproved.md`.

## API contract

Every endpoint is `GET`, `private, no-store`, takes the range parameters (`range` | `from` & `to`, `by`, `compare`) and returns the fixed response of its unit.

| Endpoint | Permission | Purpose |
| --- | --- | --- |
| `GET /api/v1/admin/analytics/reports/:reportKey` | `view-analytics` + the report's key | One report: headline figures, main chart buckets, breakdowns |
| `GET /api/v1/admin/analytics/modules/:moduleKey` | the module's key (`.specs/admin-dashboard/spec.md`) | One Dashboard module |
| `GET /api/v1/admin/analytics/strips/:stripKey` | the page's key; extra keys per figure | One page strip; figures without their key are omitted |

**Errors**
- `403` without the permission.
- `404 not_found` for an unknown key.
- `422` when a custom range is invalid (over 2 years, in the future, or From after To).
- `503 analytics_timeout` when the 5 s statement timeout fires.
- Unknown or invalid `range` and `by` values fall back to the defaults; they are not errors.

**Strip keys:** `users`, `orders`, `products`, `product`, `cancellation-requests`, `payment-reconciliation`, `wallets`, `discounts`, `discount`, `promotion`, `reviews`. The product, discount and promotion strips also take `id`.

## Data and code notes

- `shared/constants/analytics.ts` holds the range preset keys, report keys and their permission keys, and strip keys. Zod response schemas live in `shared/schemas/admin-analytics.ts`.
- `server/repositories/analytics/*` holds one query module per area. `server/services/analytics/*` applies the calendar, comparisons, buckets and the cache. The Jalali mapping of Tehran days lives in one shared utility.
- The cache is a bounded in-process map (LRU, size cap decided at build) keyed by unit + parameters. The TTL depends on whether the range includes today.
- Two indexes ship with the first slice that needs them: `order_state_history (to_state, created_at)` and `payment_attempts (redirected_at)`.
- **Packages:** `chart.js@4.6.1` and `vue-chartjs@5.3.4`, exact versions, added with the lockfile by the first slice that draws a chart.

## Out of scope

- CSV/Excel export; scheduled, emailed or Telegram reports.
- Perfume views, view-to-purchase and top searches (they wait for view recording, its 35-day purge and a counts-only rollup).
- Visitor tracking:
  - traffic and sessions;
  - add-to-cart and checkout started;
  - zero-result searches;
  - device type;
  - order attribution.
- Margin and profit, because there is no cost price.
- Any stock measure, ever.
- Year-over-year comparison and a per-module bucket switch.
- A Reviews report.
- Third-party analytics, a time-series or OLAP database, a shared cache, rollup tables.

## Verification and acceptance

- **Unit tests:**
  - every metric definition against fixed fixtures, including a cancellation on a later day, a negative day, a rate with no denominator and a mixed wallet + bank payment;
  - the Business calendar (Jalali month and week edges, Nowruz, a shorter previous month);
  - the comparison windows down to the clock time;
  - bucket choice and partial flags.
- **API tests:**
  - each unit's permissions, including a missing extra key and `view-analytics` without a source key;
  - range validation;
  - the cache TTLs, and that permission is checked before the cache;
  - the timeout answer.
- **Playwright:**
  - Reports in `fa` and `en`, at `lg` and phone width;
  - switching reports keeps the URL state;
  - drill-down links;
  - View as table;
  - each strip in its page's spec.
- **Visual test page** per Chart style, in light and dark, in both directions.
- **Final verification pass:**
  - the ≤ 300 ms p95 budget on seeded data, with `EXPLAIN ANALYZE`;
  - the ≤ 75 KB chart chunk;
  - a ≤ 100 ms draw and real touch on a mid-range phone.

## Constitution check

- **Security and privacy:**
  - no new collection;
  - permissions re-checked on every request and before the cache;
  - no personal data in responses beyond what the linked pages already show;
  - no top customers.
- **Minimal first:** live SQL with two indexes; one cache; no rollups, services or queues.
- **Money:** integer Toman, with the money traps written into each definition.
- **Localization:** one Business calendar for both languages; Persian digits and Jalali labels in `fa`.

## Assumptions (owner may change)

- **API names:** the endpoint paths and strip keys are drafts.
- **New strings:** every string not quoted here is a draft, including:
  - "View reports" / «مشاهدهٔ گزارش‌ها»;
  - "Your role can't open any report.";
  - the report names in Persian.
- **Report contents:** the breakdowns listed come from the accepted prototype (`prototype/admin-reports`). Their order within a report may change in the build.
- **Placement:** the Reports menu item is in the Dashboard group, after Dashboard, with the icon `IconChartBar`. `view-analytics` sits in the permission editor's Orders group, after `review-cancellation-requests`. Both are proposals.
- **Cache size:** the cache's size cap is set during the build.
