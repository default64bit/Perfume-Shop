# admin-dashboard

## Scope

Phase: **v1**. This feature is included in the first release.

Covers the admin **Dashboard** (`/admin`, `/en/admin`; nav key `dashboard`, no page permission):
- the twelve v1 **Dashboard modules** and the default layout;
- the pinned **Needs attention** module;
- per-module date ranges;
- **Customize** mode: choosing, removing, resizing, filling and reordering modules with drag and drop and a Move menu;
- the per-admin **Dashboard layout** and **Chart style**, their storage and their API;
- module states, links and motion.

It replaces the "Placeholder Dashboard" requirement of `.specs/admin-shell/spec.md`.

Metric definitions, the Business calendar, computation, caching and chart rules are owned by `.specs/admin-analytics/spec.md`; this spec only says which metrics each module shows.

Source decisions: wayfinder map *Admin Dashboard and shop analytics* (GitHub #344); tickets #350, #353, #354, #359, #360. Decision record: `.specs/decision-log.md` ("Admin Dashboard and shop analytics").

## Purpose

Give every admin a first page that shows the work waiting for them and the shop's health at a glance, arranged the way they want, on every device, and never showing data their role can't see.

## Terms

From `CONTEXT.md`: **Dashboard module**, **Dashboard layout**, **Needs attention** (not **Needs action**, the Orders queue), **Chart style**, **Metric**, **Report**. Also from `.specs/admin-analytics/spec.md`: **Now metric**, **Period metric**, **Unit**.

## Requirements

### Requirement: Modules

There are twelve v1 modules. Each is gated by **one** permission key; existing permission prerequisites cover the rest. A module appears **at most once** in a layout.

Widths are fractions of the row: ⅓ (`third`), ½ (`half`) or full (`full`).

| # | Key | Module | Shows | Visual | Widths (default) | Permission | Ranges (default) |
|---|---|---|---|---|---|---|---|
| 1 | `needs-attention` | **Needs attention** | queue counts (see its requirement) | list of counts | ⅓ ½ full (full) | per row | none, now |
| 2 | `sales-summary` | Sales summary | Net sales, Paid orders, Average order value, each with its change | 3 figures | ⅓ ½ (⅓) | `view-orders` | all six (Today) |
| 3 | `sales-trend` | Sales trend | Net sales per bucket, paid orders in the tooltip | bars, negative days allowed | ½ full (full) | `view-orders` | no Today or Yesterday (Last 30 days) |
| 4 | `order-pipeline` | Order pipeline | orders in each status (now), oldest unprocessed paid order (now), median hours paid → shipped (period) | counts and a figure | ⅓ ½ (⅓) | `view-orders` | all six (Last 30 days) |
| 5 | `top-perfumes` | Top perfumes | top 5 by bottles sold, with Toman | ranked list | ½ full (½) | `view-orders` | all six (Last 30 days) |
| 6 | `customers` | Customers | new customers, returning-customer rate | 2 figures with change | ⅓ ½ (½) | `view-orders` | all six (Last 30 days) |
| 7 | `new-accounts` | New accounts | new accounts with a sparkline; total accounts (now) | figure and sparkline | ⅓ ½ (⅓) | `view-users` | all six (Last 30 days) |
| 8 | `payment-health` | Payment health | payment completion rate, bank-gateway success rate (orders only) | 2 rates, change in points | ⅓ ½ (⅓) | `view-orders` | all six (Last 7 days) |
| 9 | `cancellations` | Cancellations | requests in the period, top reason, cancelled-after-payment rate | figures and the top reason | ⅓ ½ (½) | `review-cancellation-requests` | all six (Last 30 days) |
| 10 | `wallet` | Wallet | money owed with the held part (now); top-ups and wallet spent (period) | figures | ⅓ ½ (⅓) | `view-wallet-transactions` | all six (Last 30 days) |
| 11 | `discounts-promotions` | Discounts & promotions | discount given, promotion savings, top 3 codes by redemptions | figures and a short list | ½ full (½) | `manage-discounts` | all six (Last 30 days) |
| 12 | `reviews` | Reviews | average ranking with its count, the latest 5 low rankings (1–2) | figure and a short list | ⅓ ½ full (½) | `moderate-reviews` | all six (Last 30 days) |

**Ranges**
- The six module ranges are Today, Yesterday, Last 7 days, Last 30 days, This month and Last month, using the preset keys of `.specs/admin-analytics/spec.md`.
- Custom ranges and the bucket switch exist only on the Reports page. Module buckets are automatic.
- Now figures inside a module ignore the range and show no change.

**Registry:** one registry, `shared/constants/dashboard-modules.ts`, holds the key, permission, allowed widths, default width, offered ranges and default range of every module. The Zod schemas, the picker and the server all derive from it.

### Requirement: Default layout

The default layout, in order:

| # | Module | Width |
|---|---|---|
| 1 | Needs attention | full |
| 2 | Sales summary | ⅓ |
| 3 | Order pipeline | ⅓ |
| 4 | Payment health | ⅓ |
| 5 | Sales trend | full |
| 6 | Top perfumes | ½ |
| 7 | Customers | ½ |
| 8 | Cancellations | ½ |
| 9 | Reviews | ½ |

- Fill is off for every module, and each module uses its default range.
- New accounts, Wallet and Discounts & promotions are offered in the picker only.
- **An admin with few permissions** gets the same list with the modules they can't see skipped; the rest keep their order and width.
- **When nothing is left** (no visible queue and no visible module), the Dashboard shows "Your role has no Dashboard modules. Your pages are in the menu." instead of a grid. Customize and Chart style are then hidden.

#### Scenario: An admin who can only moderate reviews

- **GIVEN** an admin whose only key is `moderate-reviews`
- **WHEN** they open the Dashboard for the first time
- **THEN** they see Needs attention with only the Reviews row, then the Reviews module, and nothing else

#### Scenario: No modules

- **GIVEN** an admin whose only key is `manage-brands`
- **WHEN** they open the Dashboard
- **THEN** they see "Your role has no Dashboard modules. Your pages are in the menu." and no Customize or Chart style button

### Requirement: Needs attention

Needs attention is always first and can't be removed or moved. It may be resized and filled. It counts the work waiting now, in these rows:

| # | Row | Count (live, uncached) | Row shown with | Link |
|---|---|---|---|---|
| 1 | Payments needing review | open reconciliation cases of the needs-review kinds (`unknown`, `late_success`, `amount_mismatch`, `duplicate_success`); likely-returned cases excluded | `view-payment-reconciliation` | Payment reconciliation, Open tab |
| 2 | Refunds awaiting completion | paid orders now `cancelled` and not `refunded`; a second line "N waiting for bank details" when a bank-transfer refund has no destination yet | `view-orders` | Orders, Needs action tab, flag Refund pending |
| 3 | Paid orders awaiting processing | orders in state `paid` | `view-orders` | Orders, All tab, state Paid |
| 4 | Cancellation requests | pending requests | `review-cancellation-requests` | Cancellation requests (pending) |
| 5 | Reviews awaiting moderation | pending reviews | `moderate-reviews` | Reviews (pending) |
| 6 | Contact messages | new, unpurged messages | `manage-shop-content` | Shop content, Messages tab |

**Gating and counting**
- Each row is gated by the **view key of the page it links to**, the same key as that page's menu badge.
- Each row is counted by the **same repository function as the nav badge**, so the two always match. Rows 2 and 3 together equal the Orders **Needs action** count.
- The inbox and Telegram stay action-based; this module does not change them.

**Display**
- Every row the admin may see is always shown.
- A zero row is muted and has no link. When every row is zero, "All caught up" appears above the rows.
- A non-zero row also shows the **age of its oldest item** ("oldest 2 d", "oldest 19 h", in locale digits).
- The module is hidden when the admin can see no row.

**Freshness**
- Never cached; refetched on focus; no polling.
- Any mutation that changes a queue invalidates **both** this module and the nav counts. That covers:
  - approving or rejecting a request;
  - processing or shipping an order;
  - completing a refund;
  - resolving a case;
  - moderating a review;
  - handling a message.

#### Scenario: The module matches the badge

- **GIVEN** 3 paid orders and 2 refunds pending
- **WHEN** an admin with `view-orders` opens the Dashboard
- **THEN** rows 2 and 3 show 2 and 3, and the Orders menu badge shows 5

#### Scenario: Shipping an order updates both

- **GIVEN** the Dashboard is open in one tab and an order in another
- **WHEN** the admin ships the order and returns to the Dashboard tab
- **THEN** the module and the Orders badge both show one fewer

#### Scenario: All caught up

- **GIVEN** every visible queue is empty
- **WHEN** the Dashboard renders
- **THEN** "All caught up" appears and every row shows a muted 0 with no link

### Requirement: Module look, links and states

**Header and footer**
- Each module has a title with a tinted icon tile, its range menu (if it has ranges), its content, and a footer with "Updated HH:MM" and Refresh.
- **The footer link:**
  - **"Open report"** to the matching Reports tab with the module's range, when the admin holds `view-analytics` and that report's key;
  - otherwise a link to the source page, if they can open it;
  - otherwise no link.
- Figures with a matching filtered list link to it; for example, the oldest unprocessed order opens Orders sorted oldest first.
- Top perfumes rows link to the product page only with `view-products`; otherwise they are plain text.

**Colour and motion**
- Each module has a **fixed colour**: a tinted icon tile and a faint glow on the default shadcn look. The colours are named admin CSS variables.
- Motion plays once:
  - a staggered entrance;
  - count-up numbers;
  - bars that grow;
  - rings and lines that draw;
  - proportion bars that fill;
  - a hover lift;
  - cards sliding to their new place after a reorder.
- Changing a range replays that module's motion. A background refetch does not.
- There is **no looping animation**. Under `prefers-reduced-motion`, everything appears in its final state.
- Charts follow the chart rules and the admin's Chart style (`.specs/admin-analytics/spec.md`).

**Module states**

| State | What the module shows |
|---|---|
| Loading | a skeleton in the module's shape |
| Error | "Couldn't load" with Retry, for that module only; the rest of the Dashboard renders |
| No data | figures show **0** with "—" for the change; Sales trend draws an empty axis with "No sales in this range yet"; lists show one line ("No perfumes sold in this range", "No low rankings"); a rate with no denominator shows "—" and "No payments yet", never 0% |

**Grid**
- 6 columns at `lg` and up: ⅓ = 2, ½ = 3, full = 6.
- 2 columns on tablets: ⅓ and ½ take 1 column, full takes 2.
- 1 column on phones, in the same order.
- Column spans and animation delays are set by classes or script, never by server-rendered `style="…"` attributes.

### Requirement: Range menu

- Each module with ranges has a small menu in its header listing the ranges it offers, with the current one ticked.
- Choosing a range **saves at once**, both outside Customize and during an open Customize draft, and refetches that module.
- The change applies optimistically. If the save fails, it rolls back and an error toast appears.

#### Scenario: Changing a range during Customize

- **GIVEN** an admin in Customize who has moved two modules but not saved
- **WHEN** they change Sales summary to Yesterday
- **THEN** the range is saved at once, the draft stays open and unsaved, and a later Save of the draft does not conflict

### Requirement: Customize mode

**Entering:** a **Customize** button in the page header enters Customize mode. A sticky edit bar appears **below the admin top bar** with four controls:
- **Choose modules**;
- **Reset to default**, after a confirmation (it changes the draft only);
- **Cancel**, which discards the draft;
- **Save**.

Arranging (adding, removing, resizing, Fill, reordering) is a **draft until Save**.

**While in Customize mode**
- Cards are outlined and their contents dimmed.
- Each module shows an **edit toolbar above its title**, in this order:
  1. the **drag grip**;
  2. a **Move** button (Move to start / Move earlier / Move later / Move to end);
  3. the **size** choice among its allowed widths;
  4. a **Fill** toggle.
- A **round remove button (✕)** overhangs the module's top end corner: left in `fa`, right in `en`.
- **Needs attention** shows a lock instead of the grip, Move and ✕. It can be resized and filled.

**Saving and leaving**
- **Save** shows a busy state. It leaves Customize when it succeeds, and stays in Customize with the error when it fails.
- Leaving the page with an unsaved draft asks for confirmation.
- A refetch never replaces an open draft.

#### Scenario: Cancel discards

- **GIVEN** an admin removed Reviews and widened Sales trend in Customize
- **WHEN** they press Cancel
- **THEN** the Dashboard shows the saved layout and nothing was sent to the server

### Requirement: Choose modules

**Choose modules** opens a dialog of **preview cards with sample data**, one per module the admin may see, each with a **checkbox**:
- ticking a module adds it **at the end** of the draft, with its default width, Fill off, and its stored or default range;
- unticking removes it from the draft;
- Needs attention is ticked and locked, marked "Always shown";
- the footer counts "N of M modules chosen".

The sample data is fixed illustrative data drawn in the admin's Chart style. It is never real shop data, and it is labelled "Sample".

### Requirement: Fill

- Each module has a **Fill** flag, off by default (including for newly added modules).
- When a row ends with a gap, because the next module doesn't fit or the list ends, the gap goes to that row's Fill modules. It is split evenly, with any remainder going to the last one.
- Fill works on the 6-column desktop grid and the 2-column tablet grid. On phones it does nothing.

#### Scenario: Fill closes a gap

- **GIVEN** a row holding a ⅓ module with Fill on, followed by a full-width module
- **WHEN** the grid lays out
- **THEN** the ⅓ module grows to the full row, and the full-width module starts the next row

### Requirement: Reordering

- **Dragging:** a module is dragged by its grip (Atlassian Pragmatic drag and drop; ADR-0032). Touch uses the browser's long-press. One shared admin composable maps the hitbox's physical edge to before or after, using the container's `dir`. The same composable serves the FAQ list.
- **Move menu:** every module (except Needs attention) has a visible **Move** menu as the keyboard and single-pointer path (WCAG 2.2 SC 2.5.7). Keyboard dragging is not supported.
- **Announcements:** after a move (by drag or menu), the new position is announced in the admin's language through a live region, for example "Sales trend moved to position 3 of 8".
- **Controls:** the grip and the Move button are separate controls, because a menu that opens on pointer-down would swallow a drag. The sortable item gives its `enabled` prop an explicit default.

#### Scenario: Moving with the keyboard

- **GIVEN** Customize mode and focus on the Move button of Reviews at position 9
- **WHEN** the admin chooses Move earlier
- **THEN** Reviews is at position 8, focus stays on its Move button, and "Reviews moved to position 8 of 9" is announced

#### Scenario: Dragging in Persian

- **GIVEN** `fa` and a mixed-width grid
- **WHEN** the admin drags a module to the left half of another module
- **THEN** it is placed after that module in reading order

### Requirement: Chart style picker

- **The button:** a **Chart style** button next to Customize opens a small menu: Soft, Glow and Pro, each with a preview thumbnail, the current one ticked.
- **Saving:** it works outside Customize and saves at once, optimistically, rolling back with an error toast if the save fails. It is hidden when the admin's role has no Dashboard modules.
- **Defaults and reset:** new admins start on Soft. Reset to default does not change it.
- **Where it applies:** the choice applies to every admin chart, including Reports and strips (`.specs/admin-analytics/spec.md`), on every device.

### Requirement: Dashboard layout storage

**The table:** one row per admin in `admin_dashboard_preferences`. A missing row means every default applies.

| Column | Type | Meaning |
|---|---|---|
| `admin_user_id` | uuid PK, references `users`, on delete restrict | owner |
| `arrangement` | jsonb, **nullable** | the modules, their order, width and Fill; **null means the computed default** |
| `ranges` | jsonb, not null, default `{}` | the chosen range per module key |
| `chart_style` | text, not null, default `soft`, CHECK in (`soft`, `glow`, `pro`) | Chart style |
| `arrangement_updated_at` | timestamptz, null | the version used for the Save conflict check |
| `updated_at` | timestamptz, not null | the last change of any kind |

**Shapes:** arrangement is `{ version: 1, modules: [{ key, width: "third" | "half" | "full", fill: boolean }] }`. Ranges are `{ [moduleKey]: presetKey }`; Needs attention never appears in them.

**An admin who never customized**
- Nothing is stored for them (`arrangement` null). Every read computes the default from the registry, filtered by permission.
- A range or Chart style change creates the row but leaves `arrangement` null.
- So a later change to the default list reaches admins who never customized; customized arrangements are kept.

**Modules the admin can't see**
- **On read:** stored entries are kept, and the response omits modules whose permission the admin lacks.
- **On save:** the client sends only visible modules, and the server re-attaches the hidden entries after them, in their stored order. A submitted module whose permission was just removed is kept as hidden, not rejected.
- **When a permission is regained:** the module reappears at the end of the visible list, with its stored width, Fill and range.

**Modules added in a later release** are never added to stored arrangements automatically. They are offered in Choose modules, and appear in the computed default if they join the default list.

**Ranges and Reset**
- Ranges and the arrangement are separate data. The draft never carries ranges, and a range change never changes `arrangement_updated_at`.
- **Reset to default** resets the arrangement only; ranges and the Chart style are kept.
- A removed module keeps its range, so adding it back restores it.

**Validation**
- **On save (strict):** `422 invalid_layout` for any of these:
  - an unknown key;
  - a duplicate;
  - a width the module doesn't allow;
  - Needs attention missing or not first;
  - more than 12 entries;
  - a range the module doesn't offer;
  - a range on a module without ranges.

  An unknown Chart style is also `422`.
- **On read (lenient, never fails):** the stored document is repaired in memory:
  - removed keys are dropped;
  - the first of any duplicates is kept;
  - a width or range the module no longer offers becomes the module's default;
  - Needs attention is put first, and added with its default width if missing.

  The repair is written only on the admin's next Save.
- **Format changes:** the document carries `version: 1`. A future incompatible format is migrated on read.
- **Removed styles:** removing a Chart style in a later release migrates its rows to `soft`.

**Concurrency**
- A Customize Save sends the `arrangementUpdatedAt` it loaded. A mismatch answers `409 stale_layout`, and the client shows "Your Dashboard was changed on another device" with **Load latest**, which discards the draft.
- Ranges and the Chart style are last write wins.

**Audit and lifecycle**
- Layout, range and Chart style changes are **not audited** and send no notifications; they are personal preferences.
- The row lives as long as the account (accounts are never deleted in v1). It is kept when admin access is lost, used again if access is regained, and never purged.
- Module keys may appear in structured logs (no personal data).

#### Scenario: First save

- **GIVEN** an admin with no stored row
- **WHEN** they remove Reviews in Customize and Save
- **THEN** a row is created with the eight remaining default modules in `arrangement`, and `isDefault` becomes false

#### Scenario: Saving from two devices

- **GIVEN** an admin who opened Customize on a laptop and on a phone
- **WHEN** they save on the phone, then on the laptop
- **THEN** the laptop's save answers `409 stale_layout` and offers Load latest

#### Scenario: Losing and regaining a permission

- **GIVEN** a stored layout with Wallet at position 4
- **WHEN** the admin loses `view-wallet-transactions`, saves a new order, then regains the key
- **THEN** Wallet was hidden but kept, and now reappears at the end with its stored width and range

#### Scenario: Reset keeps ranges

- **GIVEN** an admin whose Sales summary range is Yesterday
- **WHEN** they Reset to default and Save without other changes
- **THEN** `arrangement` becomes null, and Sales summary still shows Yesterday

### Requirement: Client data

- **One query:** the Dashboard reads its preferences with one Vue Query query, `["admin", "dashboard-preferences"]`.
- **One request per module:** each module fetches its own unit (`GET /api/v1/admin/analytics/modules/:moduleKey`) with its range. The modules render independently.
- **Rendering:** the page and its grid are server-rendered from the preferences; module data and charts load after hydration.

## API contract

All endpoints are under `/api/v1/admin/account/dashboard`. Any admin may call them, because the Dashboard needs no permission; a non-admin gets `403`. They always act on the signed-in admin's own row; no admin id appears in a URL. Mutations go through the CSRF guard.

| Endpoint | Body | Effect |
| --- | --- | --- |
| `GET /api/v1/admin/account/dashboard` | — | Returns the arrangement the admin can see (repaired), `isDefault`, the ranges with defaults filled in, `chartStyle`, `arrangementUpdatedAt`, and the module keys the picker may offer |
| `PUT /api/v1/admin/account/dashboard/arrangement` | `{ modules, expectedUpdatedAt }` | Saves the Customize draft |
| `DELETE /api/v1/admin/account/dashboard/arrangement?expectedUpdatedAt=` | — | Saves a draft that was Reset and left unchanged: sets `arrangement` to null |
| `PUT /api/v1/admin/account/dashboard/ranges/:moduleKey` | `{ range }` | Saves one range at once, also for a module that is only in the unsaved draft |
| `PUT /api/v1/admin/account/dashboard/chart-style` | `{ chartStyle }` | Saves the Chart style at once |

Errors: `403`, `409 stale_layout`, `422 invalid_layout`, `422` for an unknown range or style, and `404 not_found` for an unknown module key in the ranges path.

Module data: `GET /api/v1/admin/analytics/modules/:moduleKey` (`.specs/admin-analytics/spec.md`). It needs the module's key; Needs attention returns only the rows the admin may see, and `403` when there are none.

## Data and code notes

- **New table** `admin_dashboard_preferences`, created by one migration through `just db-generate`.
- **Shared code:**
  - the registry is `shared/constants/dashboard-modules.ts`;
  - the schemas are in `shared/schemas/admin-dashboard.ts`;
  - the Needs attention counts reuse the nav-count repository functions (`countNeedsReview`, `countPending`, `countPendingReviews`, `countNewUnpurged`, and the Orders needs-action parts).
- **Components** in `app/components/admin/dashboard/`, built from `components/ui/` primitives: the grid, module card, edit toolbar, picker dialog, Move menu, sortable item and range menu.
- **Packages:**
  - `@atlaskit/pragmatic-drag-and-drop` 4.0.0, `-hitbox` 3.0.0 and `-live-region` 2.1.0, at exact versions, added by the Customize slice;
  - `-auto-scroll` only if a long page needs it;
  - the chart packages, as in `.specs/admin-analytics/spec.md`.

## Out of scope

- A shop-wide layout set by a super admin.
- A separate mobile layout, or a free-form canvas.
- Modules beyond the twelve.
- Custom ranges or a bucket switch on modules.
- Keyboard dragging; the Move menu is the keyboard path.
- Looping animations.
- Polling.

## Verification and acceptance

- **Unit tests:**
  - the registry and schemas (each validation rule);
  - the lenient read repair;
  - Fill packing (desktop and tablet);
  - the hidden-module merge;
  - the default layout filtered by permission.
- **API tests:**
  - every endpoint, as an admin and as a non-admin;
  - `409 stale_layout`;
  - a range change during a draft;
  - Reset keeping ranges and style;
  - a missing row;
  - Needs attention rows per key, matching the nav counts.
- **Playwright:**
  - first visit with the default layout;
  - a few-permissions admin and the no-modules message;
  - Customize: choose, remove, resize, Fill, Move menu, drag in `fa` and `en`, Cancel and Save;
  - Load latest after a conflict;
  - the Chart style picker;
  - the range menu;
  - phone width;
  - reduced motion.

## Constitution check

- **Security:**
  - the server re-checks every module's permission on every data request;
  - the layout API only ever touches the caller's own row;
  - no admin id in URLs;
  - CSRF on mutations.
- **Minimal first:** one table, one registry, no audit for personal preferences, no polling.
- **Accessibility:** a Move menu for every draggable item, live-region announcements, focus kept after moves, and reduced motion respected.

## Assumptions (owner may change)

- **Strings:** every string not quoted in this spec is a draft listed in `i18n/unapproved.md`, including the module titles in Persian, "Sample" and the move announcement.
- **Leaving with a draft:** the confirmation when leaving with an unsaved draft is a proposal.
- **Picker sample data:** the sample data in the picker is illustrative and chosen during the build.
- **Picker-only modules:** the default widths of the three picker-only modules (New accounts ⅓, Wallet ⅓, Discounts & promotions ½) are proposals.
