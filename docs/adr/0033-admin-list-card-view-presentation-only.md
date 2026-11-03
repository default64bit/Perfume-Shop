# ADR-0033: Admin list card view is a presentation-only switch held in page memory

- **Status:** Accepted
- **Date:** 2026-11-03
- **Deciders:** Product owner (card view prototype, branch `prototype/admin-card-view`)

## Context

The owner wants seven admin lists (Brands, Scent notes, Occasions, Bottle sizes, Discount codes, Promotions, Roles) to show their records as cards as well as in the table, switchable at any time, with only the presentation changing, no saved preference and the table as the default. Admin lists are server-driven: the URL holds search, filters and the page, a Vue Query request returns 20 rows, and `ui/data-table` draws them with a Previous/Next footer (ADR-0011, ADR-0012). No toggle-group primitive was installed.

The prototype compared three switch and card designs on the real pages. The owner picked one switch for every page and a card shape per page (`.specs/decision-log.md`, 2026-11-03).

## Decision

1. **The view is page state, not list state.** Each page holds `ref<AdminListView>("table")`. It is not added to the URL, browser storage, Pinia or the server. The list query, its key and the URL stay exactly the same in both views, so switching sends no request and cannot change what is listed.
2. **One switch, from a shadcn-vue primitive.** `components/ui/toggle` and `components/ui/toggle-group` were added with the shadcn-vue CLI (2.8.2). Two fixes were made to the generated files: the CLI's `cn` import path was corrected, and the Google Fonts `@import` it added to `tailwind.css` was removed (fonts are self-hosted, ADR-0024). `components/admin/AdminViewSwitch.vue` wraps a single-choice `ToggleGroup`. It ignores the empty value Reka emits when the chosen item is clicked again, so one view is always chosen.
3. **One list container, three card shapes.** `AdminCardList.vue` takes the page's rows, total, page size and `v-model:page`. It renders a `ul` of cards from a scoped slot, the page's own "no results" content, and the existing `DataTablePagination` footer. Its `layout` only sets the grid. The section hue (`--admin-hue`) is set once on the list, so card media tiles match the page icon. The cards are `AdminRowCard` (one line), `AdminStatCard` (headline number, optional whole-card link) and `AdminTileCard` (picture on top). Labelled values use `AdminCardFacts`, a `dl`. All of them are admin compositions over default shadcn tokens. They hold no data logic: each page maps its rows to card props and reuses its existing row-actions component.
4. **Promotion list rows carry their image.** The list query joins `media_objects` the same way the detail query does, and returns `AdminPromotionListItem.image`, a public URL and never a storage key. No migration is needed.

## Alternatives considered

- **`?view=cards` in the URL.** This would be shareable and survive a reload. The owner chose not to keep the preference, and the list pages rebuild their query on every search or page change.
- **`localStorage`.** This is a saved preference by another name, which the owner ruled out.
- **One generic card driven by a field schema.** The prototype used one, but the three approved shapes differ in structure (media placement, headline, link). Three small components with slots are clearer than one component full of conditionals.
- **Hand-rolled pressed buttons for the switch.** The prototype used these. They would duplicate Reka's roving focus and pressed-state semantics (Constitution VI).

## Consequences

- **Positive:** the switch cannot alter the list's behaviour, and it needs no persistence, migration or API change apart from the promotion image. Another admin list can adopt it with one `ref`, the switch and an `AdminCardList` block.
- **Negative / trade-offs:** each page keeps a table definition and a card template side by side, so a new column must be added to both. The "no results" content is repeated in the table's and the cards' `#empty` slots.
- **Follow-ups:** none planned. If the owner later wants the choice remembered, a per-viewer convenience such as `localStorage` would supersede decision 1 with a new ADR.
