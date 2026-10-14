# Tasks

## 1. Constitution and planning sync

- [x] 1.1 Amend `openspec/constitution.md` to 3.2.0: Sync Impact Report, expand Principle VI with Figma SoT nodes `33:12` / `9:2` and responsive-without-mobile-frames, add i18n/RTL (`fa` default, `en`, full RTL/LTR), admin UI without Figma (shared tokens; stock shadcn-vue when undesigned), update Technology Stack / Design System Governance, set Last Amended — verify version header reads 3.2.0 and principles mention those rules
- [x] 1.2 Confirm change deltas validate with `openspec validate figma-design-system-and-i18n --strict` (or project-equivalent) and fix any reported delta format issues

## 2. Design system (Figma → Tailwind / shadcn-vue)

- [x] 2.1 Pull tokens from Figma Components `33:12` via Figma MCP and write them once into project CSS variables / Tailwind theme (background, foreground, primary, muted, border, destructive, success, warning, info, radii) — verify no hardcoded hex in new theme files and values match Figma
- [x] 2.2 Configure `shadcn-nuxt` so default component CSS variables consume the imported tokens — verify a stock Button/Input render using `--primary` / `--background` from the import
- [x] 2.3 Add shadcn-vue primitives required by Figma: Button (from Figma usage), Input, Label, Checkbox, Switch, Dialog, Badge or Toggle chips, Accordion, Sonner toaster — verify each mounts in a Story/dev page without console errors
- [x] 2.4 Implement storefront composites from Components `33:12`: Header (guest/signed-in), Mobile nav, Product Card/Featured, Shop product (Available/Unavailable × Desktop/Compact), Note chip/pill, Filter chip, Search field, Why card, FAQ item, empty states set — verify variants match Figma structure under tokens on desktop and a ~375px viewport
- [x] 2.5 Document in code comments or a short `components` index which Figma node IDs map to which Vue components — verify Header maps to `33:62`/`33:15` family and FAQ to `41:121`/`41:122`

## 3. Internationalization

- [x] 3.1 Configure `@nuxtjs/i18n` with locales `fa` and `en`, `defaultLocale: 'fa'`, browser language detection off on first visit, and document `dir` RTL for `fa` / LTR for `en` — verify first visit with English Accept-Language still loads `fa` and `dir=rtl`
- [x] 3.2 Add message catalogs for shared chrome (Header, Footer, FAQ shells, auth dialog, empty states, admin chrome) in `fa` and `en` — verify switching locale swaps strings and direction without reload errors
- [x] 3.3 Apply logical CSS (`ms`/`me`, `ps`/`pe`, `start`/`end`) on Header, Mobile nav, and landing sections — verify mirrored layout in `fa` vs `en` at mobile and desktop widths

## 4. Landing

- [x] 4.1 Implement landing page composition per Figma `9:2`: Header → Hero → Popular → Why pick us → Notes → FAQ → Footer — verify section order matches and page is public without auth
- [x] 4.2 Wire Header search and category entry to catalog-browsing behavior — verify search and category navigation work from Header
- [x] 4.3 Implement Popular section using popular-perfumes ordering — verify order and empty products state when no perfumes
- [x] 4.4 Implement FAQ answers for the four required topics using FAQ accordion component — verify all four topics present in both locales
- [x] 4.5 Implement Footer contact, social links, and About link — verify social opens target profile and About navigates to dedicated page
- [x] 4.6 Make landing responsive with Mobile nav — verify usable layout at ~375px without horizontal clipping of primary chrome

## 5. Products and inventory (unavailable)

- [x] 5.1 Specify and add Prisma perfume unavailable field (boolean or timestamp) with no stock columns — verify migration adds only availability flag and inventory rules still have no stock tables
- [x] 5.2 Admin API/UI to mark perfume unavailable/available behind permission — verify permitted admin can toggle and unpermitted admin is denied
- [x] 5.3 Reject add-to-cart and checkout lines for unavailable perfumes server-side — verify API returns error and cart unchanged
- [x] 5.4 Render Shop product Unavailable variants on product page — verify unavailable perfume shows unavailable UI and reviews region still loads

## 6. Catalog browsing

- [x] 6.1 Keep unavailable perfumes in list/search/Popular with unavailable visual state — verify listed and not orderable from the card
- [x] 6.2 Implement availability filter (available / unavailable) without out-of-stock stock option — verify both filter modes and default showing both
- [x] 6.3 Implement price-range filter on bottle-size prices — verify min/max filters include perfumes with any size in range
- [x] 6.4 Implement category filters, sorts (price, age, most seller, suggested), and bilingual search per existing catalog rules using Figma filter/search components — verify each sort/filter scenario from catalog-browsing spec
- [x] 6.5 Show empty products state when list/search is empty — verify Figma empty products state appears

## 7. Reviews

- [x] 7.1 Implement review submit/verify/reject flows per reviews spec using Ranking, Review, Reviews, Review form components — verify guest read, auth required to write, pending hidden, admin verify
- [x] 7.2 Compute and show buyer mark when author has paid-or-later order containing the perfume — verify badge on/off cases and non-buyer can still submit
- [x] 7.3 Show empty reviews state plus empty stars when no verified reviews — verify both empty UI and empty average

## 8. Authentication

- [x] 8.1 Implement shared Sign-in dialog variants (phone, code, wrong, expired, too many attempts) from Figma `44:106` wired to OTP rules — verify each variant and OTP limits/expiry/resend interval
- [x] 8.2 Enforce admin panel 404 for guests and non-admins; seed default admin from env — verify 404 and seeded admin sign-in
- [x] 8.3 Localize auth dialog for `fa`/`en` with RTL/LTR — verify both locales

## 9. Cart

- [x] 9.1 Implement cart page and Cart dropdown from Figma; persist cart in browser for one week — verify refresh persistence and expiry empties cart
- [x] 9.2 Enforce line rules (perfume + bottle size, multi-size lines) and block unavailable adds — verify lines and unavailable rejection
- [x] 9.3 Empty cart state from Figma; guest checkout prompts login dialog or redirect per design — verify empty state and guest checkout gate
- [x] 9.4 Responsive cart + Mobile nav integration — verify ~375px usability

## 10. Orders and checkout

- [x] 10.1 Implement central order state machine transition function and persist states — verify transitions only through that function
- [x] 10.2 Checkout: required contact fields, saved address select/add, discount code, gift wrap using Figma Checkout field, Checkbox, Address option — verify validation and address select scenarios
- [x] 10.3 Admin discount code create permission + apply reduction to payable amount — verify recognized/unrecognized code behavior
- [x] 10.4 Order status badges and Order cards for all machine states in shopper UI — verify each state variant renders
- [x] 10.5 Ensure order transitions never touch stock — verify no stock tables/writes in order path tests

## 11. Payments

- [x] 11.1 Implement `PaymentProvider` with Zarinpal create/verify/callback; server-only secret; idempotent `101` — verify duplicate callback does not double-fulfill
- [x] 11.2 Consistent Toman/Rial unit end-to-end; no card data on Nitro — verify unit match and redirect-hosted flow
- [x] 11.3 Localize payment chrome; reuse shared form components — verify `fa` RTL payment messaging before redirect

## 12. Profile

- [x] 12.1 Profile gate (auth required) with Figma Profile nav (Account, Addresses, Wallet, Orders, Favorites) — verify guest blocked and nav sections present
- [x] 12.2 Wallet balance display, charge via PaymentProvider, wallet transactions UI — verify zero default, verified increase, duplicate callback safe
- [x] 12.3 Orders list with state + payment transaction; favorites add/remove — verify isolation to current user
- [x] 12.4 Empty states for addresses, orders, favorites, wallet — verify each empty Figma state

## 13. SEO and performance

- [x] 13.1 SSR for product, category, about; landing rendering mode per constitution Principle VIII — verify view-source HTML contains main content
- [x] 13.2 Dedicated About page linked from Footer with longer shop account — verify SSR and Footer link
- [x] 13.3 `@nuxt/image` for product images; pagination + DB indexes for filter/search columns — verify image component usage and indexed columns in Prisma schema
- [x] 13.4 Product schema.org + `useSeoMeta`; sitemap + `robots.txt` — verify crawler meta present
- [x] 13.5 Responsive acceptance for public pages at mobile width — verify about/product/landing usable at ~375px

## 14. Admin panel and admin accounts

- [x] 14.1 Scaffold admin layout with shared tokens + shadcn-vue sidebar/table/form patterns; apply internationalization — verify `fa`/`en` and narrow viewport usability
- [x] 14.2 Use stock shadcn-vue as-is for admin-only undesigned controls — verify no one-off hex/radius on those controls
- [x] 14.3 Roles/permissions seeding, super role rules, create/demote/disable/delete admin and user flows per admin-accounts — verify super role immutable and default admin protected
- [x] 14.4 Admin screens for perfumes (incl. unavailable), bottle sizes, discount codes, review verify/reject, landing content as needed — verify each action checks its permission
- [x] 14.5 Confirm admin panel address returns 404 for non-admins and disabled admins — verify authentication scenarios

## 15. Cross-cutting verification

- [x] 15.1 Run unit/route tests for unavailable, buyer mark, OTP limits, payment idempotency, and order transitions — verify suite passes for those areas
- [ ] 15.2 Manual or Playwright smoke: landing `fa` mobile, catalog unavailable card, sign-in dialog, empty cart, admin 404 as guest — verify each smoke path
