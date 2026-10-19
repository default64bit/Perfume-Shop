# Spec audit: prerequisites between records

Research for GitHub issue #73 (child of map #71). Facts only; no decisions or recommendations.

**Question.** Across `.specs/*/spec.md`, `docs/adr`, the decision log and the data model, where does creating or using one record require another record to exist or to be in a given state? For each: dependent record, prerequisite, hard (server-enforced) or advisory, and the spec sentence. Also: which creatable records are described as simple (dialog) versus complex (dedicated page).

**Sources read in full:** `.specs/products`, `inventory`, `discounts`, `reviews`, `admin-accounts`, `shop-content`, `shop-settings`, `orders`, `cart`, `wallet`, `profile`, `payments`. **Read by targeted search (headings and keyword hits, not every line):** `.specs/admin-shell`, `authentication`, `notifications`, `catalog-browsing`, `landing`, `storefront-shell`, `audit-log`, `.specs/decision-log.md`, `.specs/constitution.md`, `CONTEXT.md`, `docs/architecture/data-model.md`, ADR-0007 and ADR-0010. **Not read for this audit:** `deployment`, `localization`, `seo-and-performance`, `design-system` (except `component-architecture.md` line 68) and the remaining ADRs.

## How to read the tables

- **Hard** = the cited sentence says the operation is rejected, MUST NOT occur, or that the server MUST enforce it.
- **Advisory** = the cited sentence describes only UI behaviour or guidance and does not state a rejection.
- **Display** = the prerequisite controls whether a public section renders; no write is rejected.
- **Not stated** = the spec is silent; recorded because the question could arise.
- Paths are relative to the repo root. Quoted text is verbatim from the cited file.

---

## 1. Catalog: what a perfume needs

### 1.1 Publishing a perfume (hard)

Source: `.specs/products/spec.md`, "Requirement: Publication validation".

> "A perfume MUST NOT be published unless it has all of the following:" ... "The server MUST enforce publication validation regardless of frontend form state."

| Dependent | Prerequisite | Kind | Spec sentence (verbatim) |
|---|---|---|---|
| Perfume (publish) | Persian and English name | Hard | "a non-empty Persian name and English name;" |
| Perfume (publish) | Persian and English description | Hard | "a non-empty Persian description and English description;" |
| Perfume (publish) | One brand (must already exist) | Hard | "one assigned brand;" |
| Perfume (publish) | At least one scent note (must already exist) | Hard | "at least one assigned scent note;" |
| Perfume (publish) | Gender, temperature, at least one occasion (occasion must already exist) | Hard | "all required product details: gender (`women`, `men`, or `both`), temperature classification (`cold` or `warm`), and at least one occasion;" |
| Perfume (publish) | Unique slug | Hard | "a unique non-empty URL slug;" |
| Perfume (publish) | At least one image with fa and en alt text | Hard | "at least one product image, with Persian and English alt text for every image;" |
| Perfume (publish) | A price for every globally enabled bottle size (so enabled sizes must exist and be priced) | Hard | "a valid positive integer-Toman price for every globally enabled bottle size." |
| Perfume (publish) | Localized labels on the referenced notes/occasions | Hard | Scenario "Both languages are required for publication": "WHEN a perfume lacks either its Persian or English name/description, or a required note/occasion lacks either localized label THEN publication is rejected and the missing localized fields are identified" |
| Perfume (save as draft) | Nothing | n/a | "Draft creation and editing MAY temporarily lack these fields." and "A `draft` perfume may be incomplete" |

Corroboration: `.specs/decision-log.md` ("Perfumes have lifecycle status `draft`, `published`, or `archived` ... published perfumes require Persian/English names and descriptions, localized notes/occasion labels, required attributes, at least one image with Persian/English alt text, and a positive integer-Toman price for every enabled bottle size."); `docs/architecture/data-model.md` `perfumes` ("Publication requires both locales, valid images, and a positive price for every globally enabled size.").

Facts about where each reference is stated:
- Brand: `.specs/products/spec.md` "Brands": "A perfume MUST reference one reusable brand entity when it is published." The data model says `perfumes` has a "brand reference" without stating nullability.
- Scent notes: "A perfume MUST reference at least one scent note before publication."
- Occasions: "Published perfumes MUST reference at least one occasion."
- No spec sentence says a draft needs a brand, note, occasion or size in order to be created.

### 1.2 Prices, sizes and re-publishing

| Dependent | Prerequisite | Kind | Spec sentence (verbatim) |
|---|---|---|---|
| Draft perfume (publish) | Price for every enabled size | Hard | "A draft MUST have a valid price for every globally enabled size before it can be published;" |
| Archived perfume (republish) | Price for every enabled size | Hard | "an archived perfume MUST have a valid price for every globally enabled size before it can be republished." |
| Bottle size (enable) | Every published perfume (including published-but-unavailable) has a valid price for that size | Hard | "A new size MUST become enabled and purchasable only when every published perfume has a valid price for it; activating a partially priced eligible set is forbidden." |
| Bottle size (enable) | Drafts and archived perfumes are not prerequisites | Hard (negative) | "Draft and archived perfumes MUST NOT block size activation." |
| Bottle size (enable) | Atomic from the shopper's view | Hard | "The size/price activation MUST be atomic from the shopper's perspective." |
| Perfume price row | Perfume and size both exist; one price per pair | Hard | `docs/architecture/data-model.md` `perfume_size_prices`: "Composite unique key `(perfume_id, bottle_size_id)` and nonnegative/positive integer-Toman price constraint (sold prices must be positive)." |

Source for the first five rows: `.specs/products/spec.md`, "Requirement: Global bottle sizes and prices". Same rule in `.specs/decision-log.md` ("Global bottle-size activation") and `docs/architecture/data-model.md` `bottle_sizes`.

Starting state: "Global rows for 10, 20, 30, 50 and 100 ml are seeded once with stable keys." (`docs/architecture/data-model.md` `bottle_sizes`). `.specs/decision-log.md`, "Initial seed scope": "seed only immutable system/reference data: the five enabled global bottle sizes (10/20/30/50/100 ml), the full seeded permission catalog and `super` role, and the environment-configured default admin. Seeds MUST NOT create products, brands, scent notes, occasions, reviews, or FAQs." So at first run the sizes exist and are enabled; brands, scent notes, occasions and perfumes do not exist.

### 1.3 Brand, scent note, occasion (the taxonomy records)

| Record | Fields required to create (spec) | Prerequisite to create | Delete rule | Spec sentence |
|---|---|---|---|---|
| Brand | English official name required; Persian alias optional; one image optional (if present: JPEG/PNG/WebP, 10 MiB, fa+en alt text) | None stated | Hard: deletable only while zero perfumes reference it | "A brand MUST have an English official name, MAY have a Persian display alias, and MAY have one uploaded brand image." / "An authorized admin MAY permanently delete a brand only while zero perfumes reference it; once any perfume references a brand, it becomes permanent and editable only — it MUST NOT be hard-deleted or archived." (`.specs/products/spec.md` "Brands") |
| Scent note | Persian label and English label required; one image optional (same limits; fa+en alt text if present) | None stated | Hard: same zero-reference rule | "A scent note MUST be a reusable entity with a Persian label and English label." (`.specs/products/spec.md` "Scent notes") |
| Occasion | Persian and English display names required; icon from the existing library allowed; no image upload | None stated | Hard: same zero-reference rule | "Occasions are reusable, admin-managed labels with Persian and English display names." / "custom occasion image uploads are not required by v1." (`.specs/products/spec.md` "Occasions and localized labels") |

Further facts:
- Delete outcome: "THEN the operation is rejected; the entity remains editable but cannot be deleted or archived while referenced" (Scenario "Admin attempts to delete a referenced taxonomy entity"). Successful delete: "the entity is permanently removed and the deletion is audit logged".
- Database enforcement: "Brands, notes and occasions can be deleted only while unreferenced (`RESTRICT` from `perfumes`, `perfume_scent_notes`, `perfume_occasions`)." (`docs/architecture/data-model.md`, "No hard deletes of core records"). The same file says deletion is checked "via the relevant FK/join table before allowing the delete" and the operation "must reject it rather than hard-delete or soft-archive it".
- No archive state: `.specs/decision-log.md`, Taxonomy archiving item: "Brand, scent note, and occasion have **no archive state at all**."
- Permissions: `manage-brands`, `manage-scent-notes`, `manage-occasions` (`.specs/admin-accounts/spec.md` "V1 permission catalog"). No separate view/create/delete keys exist for these three; the admin-shell nav table gates each page on its `manage-*` key.
- Gender and temperature are not records: "Gender (`women`/`men`/`both`) and temperature (`cold`/`warm`) remain fixed code-level enums on the perfume record, not admin-managed entities" (`.specs/decision-log.md`).
- Audit: "product/catalog changes (including brand/scent-note/occasion deletion, which only succeeds while unreferenced)" (`.specs/audit-log/spec.md`).
- Search: the data model says a perfume's `search_text` "includes its brand, note and occasion labels and is rebuilt transactionally when any of them chang[e]" (`docs/architecture/data-model.md`, Search).

### 1.4 Images

| Dependent | Prerequisite | Kind | Spec sentence |
|---|---|---|---|
| Published perfume | At least one image and exactly one primary image at every committed operation | Hard | "A published perfume MUST never end a committed operation with zero images or without exactly one primary image." |
| Removing the last image from a published perfume | A replacement in the same atomic operation, or the perfume is first moved out of published | Hard | "The final image MUST NOT be removed from a published perfume unless a replacement image is added in the same atomic operation or the perfume is first moved out of the published lifecycle." |
| Primary image removed | First remaining image becomes primary unless another is chosen in the same operation | Hard | `.specs/products/spec.md` "Product images" |
| Order line | A media object referenced by an order-line image key cannot be physically deleted | Hard | "Any media object ever referenced by a stored order line's image-key snapshot MUST NOT be physically deleted while any order line still references it" (`.specs/orders/spec.md` "Historical order-line display and media retention"); FK `ON DELETE RESTRICT` (`docs/architecture/data-model.md`, Media). |
| Perfume image upload | Server-side validation of format and size | Hard | "Upload validation MUST be enforced on the server and MUST NOT rely solely on client-provided MIME type or size metadata." |

### 1.5 Other perfume-side rules

- Slug: "Slug uniqueness MUST be enforced by the database as well as server validation." Duplicate scenario: "WHEN an admin tries to assign a slug already used by another perfume or historical route mapping THEN the change is rejected without changing the canonical route". Changing a published perfume's slug requires keeping the old one as a redirect. (`.specs/products/spec.md` "Slugs and changes to public URLs"). Hard.
- Additional detail rows are optional; "if a published row has empty required values in either locale, validation MUST prevent saving/publishing that row until completed or removed." (`.specs/products/spec.md` "Product attributes"). Hard.
- Permission split on product actions: `view-products`, `create-products`, `edit-products`, `publish-products`, `archive-products`, `manage-product-availability`, `manage-product-prices`, `manage-product-images` (`.specs/admin-accounts/spec.md`). "Every admin API action MUST enforce its required permission server-side even if the related UI control is absent or hidden."
- Availability: "A published perfume MAY be marked `unavailable` by an authorized admin." (`.specs/products/spec.md`). The `available`/`unavailable` field is stated to be independent of lifecycle; the spec does not describe marking a draft or archived perfume unavailable. Not stated for drafts.
- Archive: "An admin MUST be able to save a draft, publish a valid draft, edit a published perfume, mark a published perfume unavailable/available, and archive a perfume if authorized." No hard delete: "Perfumes are archived, never deleted; users are disabled, never deleted. Foreign keys to them are `RESTRICT`." (`docs/architecture/data-model.md`).

---

## 2. Orders and checkout

### 2.1 Creating an order

| Dependent | Prerequisite | Kind | Spec sentence (verbatim) and path |
|---|---|---|---|
| Order | Authenticated session | Hard | "Initiating checkout — selecting an address and being redirected to payment — MUST require an authenticated session." (`.specs/authentication/spec.md`); "A guest who continues to checkout MUST be asked to sign in through the authentication flow before an order can be created." (`.specs/cart/spec.md`) |
| Order | Delivery fee and free-delivery threshold both configured | Hard | Scenario "Delivery settings are incomplete": "WHEN a shopper attempts to create an order THEN order creation is rejected with a clear configuration-unavailable error, and no order, wallet hold, or payment attempt is created" (`.specs/shop-settings/spec.md`). Also: "They MUST both be explicitly configured before the shop accepts order creation; the application MUST NOT invent default values." (`.specs/orders/spec.md`) |
| Order | Given name and family name | Hard | "The server MUST reject order creation if a required contact field is missing." (`.specs/orders/spec.md` "Order contact") |
| Order | Verified account phone | Hard | "MUST use the user's currently verified canonical account phone as the purchaser phone for that order." (same) |
| Order | A saved address of the current user, selected | Hard | "An address MUST be saved to the logged-in user before it can be used at checkout." / "MUST require selecting one before order creation." / Scenario "Shopper has not selected an address": "the order is not created" (`.specs/orders/spec.md`) |
| Saved address | Province, city, 10-digit postal code, address text, recipient phone | Hard | "Every saved address MUST include province, city, a 10-digit Iranian postal code, full address text, and a valid recipient phone." (`.specs/profile/spec.md`) |
| Order | Cart lines: published, available perfume + globally enabled size, quantity 1 to 5 | Hard | "A visitor MUST be able to add a published, available perfume and a globally enabled bottle size to the cart." / "checkout validation MUST reject tampered quantities outside this range." (`.specs/cart/spec.md`) |
| Order | No unavailable, archived or disabled-size lines remain | Hard (checkout) | "Checkout MUST be blocked until all unavailable lines are removed." / "checkout MUST be blocked until the line is removed." (`.specs/cart/spec.md`, `.specs/products/spec.md`) |
| Order | Valid, unexpired, unconsumed checkout quote bound to current inputs | Hard | "A token can create at most one order." / "Order creation MUST validate the token's owner, expiry, binding, and current data" (`.specs/orders/spec.md` "Checkout quote") |
| Order with gift wrap | A valid positive gift-wrap fee configured | Hard | "The server MUST reject any tampered request that selects gift wrap without a valid configured fee" (`.specs/shop-settings/spec.md`) |
| Order without gift wrap | Gift-wrap fee absent | Advisory (storefront) and Hard (server) | "If the fee is absent or invalid, the storefront MUST hide or disable the gift-wrap choice, while checkout without gift wrap remains available" and "Missing gift-wrap configuration MUST NOT by itself block the entire shop from accepting orders." |
| Order | Discount code | Optional | See section 3. |
| Admin awareness of missing settings | Setup warning | Advisory | "checkout is disabled with an admin-facing setup warning until required fee values are set." (`docs/architecture/data-model.md`, Content and settings); "The admin settings UI MUST show whether both settings are configured and valid." (`.specs/shop-settings/spec.md`) |

Starting state: "Delivery fee and free-delivery threshold remain unconfigured until set by an admin, so order creation is disabled until they are configured; gift wrap remains unavailable until a valid positive fee is configured." (`.specs/decision-log.md`, Initial seed scope). Data model: "fees are `NULL` (unconfigured, never `0`)". An explicit saved `0` delivery fee is valid and "MUST be distinguished from a missing/unconfigured value" (`.specs/shop-settings/spec.md`).

Settings changes invalidate quotes: "Any unconsumed five-minute checkout quote calculated against the previous delivery fee or threshold MUST become invalid" (`.specs/shop-settings/spec.md`); the data model keeps a `shop_settings.revision` column bumped on every such change.

### 2.2 After an order exists

| Dependent | Prerequisite / state | Kind | Spec sentence |
|---|---|---|---|
| Existing pending order | Later archive, unavailable, disabled-size or price change does not block settlement | Hard (negative) | "a `pending_payment` order created before such a change remains payable up to its own deadline exactly as quoted." (`.specs/orders/spec.md`) |
| Direct cancel | Order is `pending_payment`, actor is the owner | Hard | "A shopper MUST be able to directly cancel their own `pending_payment` order ... Another user's order MUST never be cancellable by the shopper." |
| Cancellation request | Order is `paid` or `processing`, not `shipped` | Hard | "A shopper MUST be able to request cancellation of a paid or `processing` order that has not transitioned to `shipped`." |
| Shipment | No pending cancellation request | Hard | "shipment MUST be blocked while the request is pending." |
| Cancellation rejection | A reason | Hard | "a rejection MUST include a reason that is shown to the shopper." |
| Shipped state | Tracking code is optional | n/a | "Tracking fields are not required to mark an order shipped." |
| Tracking link | Global tracking URL prefix configured | Display | "If no URL is configured, show the code without a link." |
| Delivery correction | `manage-order-fulfillment`; order `paid`/`processing`, not `shipped` | Hard | "Once an order reaches `shipped`, no further delivery correction is permitted through this mechanism." |
| Ordinary refund | Order cancelled before shipment | Hard | "Ordinary in-app full refunds are only allowed for orders cancelled before shipment." (AGENTS.md); "The application MUST NOT offer ordinary refunds or transition `shipped`/`delivered` orders to `refunded`." (`.specs/orders/spec.md`) |
| `refunded` transition | Refund completed and recorded (wallet credit, or external transfer with reference) | Hard | "An order MUST NOT be marked refunded before the transfer result and its transaction/reference are recorded." (`.specs/orders/spec.md`); "The order MUST NOT transition to `refunded` until the transfer is confirmed completed." (`.specs/payments/spec.md`) |
| External refund | User-provided card/IBAN destination, supplied after approval | Hard | "The user provides either a card number or Iranian IBAN/Sheba destination only after a refund is approved; no destination is required on an initial cancellation request." (`.specs/payments/spec.md`) |
| Refund destination read | `view-refund-destinations` | Hard | "restrict full-value reads to admins with `view-refund-destinations`" |
| Order state change | Goes through the central transition function | Hard | "All state changes MUST pass through one server-side transition function" |

### 2.3 Payment, wallet and discount interlocks

| Dependent | Prerequisite | Kind | Spec sentence and path |
|---|---|---|---|
| Gateway redirect | Wallet contribution held first (when wallet funds apply) | Hard | "Before the first gateway redirect, the wallet contribution MUST be held against the order." (`.specs/payments/spec.md`) |
| Wallet hold | Available-to-spend funds | Hard | "MUST NOT reserve more than available funds." (`.specs/wallet/spec.md`) |
| Order paid fully by wallet | Available-to-spend at least the payable total | Hard | "If it covers the total, the order MUST settle immediately from the wallet alone without a gateway redirect" (`.specs/payments/spec.md`) |
| Each redirect | Order pending, redirect count below 3, deadline not passed | Hard | "The shopper may initiate at most three gateway redirects for the same order." (`.specs/orders/spec.md`) |
| Settlement | Server-verified `succeeded` matching identity, authority and amount | Hard | "Only a verified `succeeded` result with matching payment identity and amount can settle an order or credit a wallet." (`.specs/payments/spec.md`) |
| Late receipt on a terminal order | Admin reconciliation; no reopen | Hard | "it MUST NOT automatically fulfill or reopen an expired or cancelled order." (`.specs/orders/spec.md`) |
| Wallet top-up credit | Verified success, or admin-confirmed from provider-portal evidence | Hard | `.specs/wallet/spec.md` "Wallet top-ups are provider-verified" |
| Wallet adjustment | Adjustment permission, mandatory reason, cannot go below available-to-spend or consume held funds | Hard | `.specs/wallet/spec.md` "Wallet adjustments require permission and a reason" |
| Wallet refund | Eligible order; one credit per order; atomic with `refunded` | Hard | `.specs/wallet/spec.md` "Wallet refunds are full-order and idempotent" |

---

## 3. Discounts

| Dependent | Prerequisite | Kind | Spec sentence (verbatim) |
|---|---|---|---|
| Order uses a code | Code exists, enabled, within validity window | Hard | Scenario "Ineligible or unknown code": "WHEN a code is unknown, disabled, not yet valid, expired, below its minimum, or at its usage limit THEN it is not applied, the server returns a stable validation error, and no discount reservation is created" (`.specs/discounts/spec.md`) |
| Order uses a code | Merchandise subtotal at least the code minimum, if configured | Hard | "The minimum is evaluated against merchandise subtotal before discount, excluding delivery and gift wrap." |
| Order uses a code | Global redemption limit not reached, if configured | Hard | "Concurrent order creation MUST NOT exceed the global limit" |
| Order uses a code | User has no paid order and no active reservation for that code | Hard | "A logged-in user MUST NOT have more than one successfully paid order using the same code." / "an active reservation for that code MUST block applying that code to a second pending order for the same user." |
| Order uses a code | Reservation created atomically with the order | Hard | "Creating a reservation MUST be atomic with order creation." |
| Pending order | Later edit, disable or expiry of the code does not change it | Hard (negative) | "later edits, disabling, or expiry of the code MUST NOT change that order's snapshotted percentage, qualifying subtotal, discount amount, or eligibility to settle before the order's own payment deadline." |
| Reservation | Released on direct cancel or expiry | Hard | "An unconsumed reservation MUST be released atomically when the pending order is directly cancelled by the shopper or reaches `expired`" |
| Redemption | Consumed on payment; stays consumed after refund | Hard | "Successful redemptions remain consumed if the order is later cancelled or fully refunded." |
| Discount code (create) | Percentage 1 to 99; start and end timestamps with start before end | Hard | "The percentage MUST be an integer from 1 through 99." / "both window boundaries are required for an active code." |
| Discount code (create) | Optional minimum subtotal; optional global limit | Optional | "A code MAY configure a minimum qualifying merchandise subtotal and a global successful-redemption limit." |
| Discount code | Unique under trim and case-insensitive normalization | Hard | "The stored canonical value MUST be unique under this normalization." |
| Discount code (create, edit, enable/disable, inspect) | `manage-discounts` | Hard | "An admin with `manage-discounts` permission MUST be able to create, edit, enable/disable, and inspect discount codes." |

Facts: the discount spec states no prerequisite on any other record for creating a code (a code does not require a perfume, brand or customer to exist). It lists no delete operation: "create, edit, enable/disable, and inspect".

---

## 4. Reviews

| Dependent | Prerequisite | Kind | Spec sentence (verbatim) and path |
|---|---|---|---|
| Review (submit) | Logged-in user | Hard | "A guest MUST NOT submit a review." / "A review MUST NOT be stored until the signed-in user explicitly submits a valid ranking and text." (`.specs/reviews/spec.md`) |
| Review (submit) | A perfume | Hard | "A review belongs to one perfume and one logged-in user." |
| Review (submit) | Ranking a whole number 1 to 5; text non-empty and at most 1,000 characters | Hard | Scenarios "Ranking is missing or out of range" / "Text is empty or too long": "the review is not stored" |
| Review (submit) | No other `pending` or `verified` review by that user for that perfume | Hard | "A logged-in user MUST NOT have more than one pending or verified review for the same perfume." Rejected and hidden reviews do not block. |
| Review (submit) | A prior purchase | Not required | "Any logged-in user may submit a review without having purchased the perfume." |
| Review (submit) | Perfume lifecycle status | Not stated | The reviews spec does not state which lifecycle status a perfume needs. It says marking a perfume unavailable "MUST NOT stop a logged-in user from submitting a review". `.specs/products/spec.md` places reviews on "a published perfume's product page". |
| Buyer badge | Author has at least one order containing the perfume, payment verified, not fully refunded | Hard (derived server-side) | "The badge MUST be derived from trusted order/payment records, never a client-supplied claim." |
| Verify, reject, hide | `moderate-reviews` | Hard | "An admin without `moderate-reviews` MUST NOT verify, reject, or hide reviews." |
| Reject | A recorded reason | Hard | "Rejecting MUST keep the review hidden and require a recorded reason." |
| Hide | Review currently verified; a reason | Hard | "hiding requires a reason, removes the review from public lists and the rating average" |
| Verify | Review currently `pending` | Hard | "verify a pending review or reject it" |
| Review created by admin | — | Not applicable | The spec gives admins no create action; "Seeds MUST NOT create products, brands, scent notes, occasions, reviews, or FAQs." (`.specs/decision-log.md`) |
| Existing reviews when an account is disabled | Unchanged | Hard (negative) | "MUST NOT automatically hide, remove, or otherwise change that account's already-`verified` reviews" |

Database: partial unique index for one active review per user and perfume (`docs/architecture/data-model.md`, `reviews`). The `moderate-reviews` key "follows the seeded-permission rules in the admin-accounts spec, including membership in the super role."

---

## 5. Users, roles, permissions

| Dependent | Prerequisite | Kind | Spec sentence (verbatim) and path |
|---|---|---|---|
| Normal user (admin-created) | `create-users` | Hard | "Creating a normal user requires `create-users`." (`.specs/admin-accounts/spec.md`) |
| New admin | `create-users`, `promote-admins`, `manage-roles`; at least one role (a role must already exist) | Hard | "Creating a new admin requires `create-users`, `promote-admins`, and `manage-roles` to assign at least one role." / "A newly created or newly promoted admin MUST have at least one role before the operation commits." |
| Promote an existing user | `promote-admins`, `manage-roles`; at least one role | Hard | "Promoting an existing normal user requires `promote-admins` and `manage-roles` to assign at least one role." |
| Demote an admin | `demote-admins`, `manage-roles`; target is not the default admin | Hard | "The default admin MUST NOT be changed into a normal user." |
| Assign `super` | Actor already holds `super`, plus `manage-roles` and promotion checks | Hard | "Possessing `manage-roles` through a custom role alone MUST NOT permit assigning `super`." |
| Any admin | At least one role at all times | Hard | "An admin MAY have multiple roles and MUST have at least one role." |
| Role (create) | `manage-roles`; permissions chosen from the seeded catalog | Hard | "An admin who has the corresponding permission MUST be able to create a role, assign permissions to it, edit it, and delete it." |
| Role (delete) | No admin would be left without a role; not `super` | Hard | "Deleting a role MUST NOT leave an admin with no roles." / "The super role MUST NOT be deleted" |
| Role (`super`) | Permission set cannot be reduced | Hard | "a permission MUST NOT be removed from it." |
| Permission | Seeded only | Hard | "The admin panel MUST NOT create permissions." |
| Super role | Exists with every permission; default admin holds it | Hard | "The system MUST have a default super role that has every admin-panel permission. That role MUST be assigned to the default admin." |
| Default admin | Created at bootstrap from environment phone, only if it does not exist | Hard | "the system MUST create the configured default admin only when that account does not already exist." (`.specs/authentication/spec.md`) |
| Phone | Unique canonical `+989XXXXXXXXX` | Hard | "MUST NOT already be assigned to another active or retained account." (`.specs/profile/spec.md`, phone change) |
| Disable account | `disable-users`; target is not the default admin | Hard | "An admin other than the default admin MUST be disableable by an admin who has `disable-users`." |
| Delete account | Operation does not exist | Hard (absent) | "The `delete-users` permission MUST NOT be seeded and no account-deletion API or UI action may exist." |
| Admin page | Matching permission among the admin's roles | Hard | "Every admin page except the Dashboard MUST declare `definePageMeta({ permission })`" and the Vue middleware throws a 404 when the key is missing (`.specs/admin-shell/spec.md`); "Every admin API action MUST enforce its required permission server-side" (`.specs/admin-accounts/spec.md`) |
| Menu entry | Permission held and page exists in the router | Display | "The side menu MUST render only declared items that pass both filters"; availability: "`routeName` resolves to a real page in the router" (`.specs/admin-shell/spec.md`) |

---

## 6. Shop content, settings and notifications

| Dependent | Prerequisite | Kind | Spec sentence (verbatim) and path |
|---|---|---|---|
| About content (publish) | Both locales complete (excerpt and body) | Hard | "Both locale versions MUST be complete before the content is published. Draft edits MUST NOT partially replace the currently published content until validation succeeds." (`.specs/shop-content/spec.md`) |
| Policy page (publish) | Both locales present and approved | Hard | "Both locale versions MUST be present and approved before a policy page can be published." |
| Policy page (public) | Both locales published | Display | When not configured in both locales the page "shows a deliberate unavailable/unpublished state" (Scenario "A policy page is not configured in both locales") |
| FAQ entry (create) | Persian and English question and answer | Hard | Scenario "FAQ save validation fails": "the save is rejected and no public FAQ entry is created or changed" |
| FAQ list | None; starts empty; never seeded | n/a | "The initial FAQ list MUST be empty. Database seed scripts MUST NEVER create FAQ rows" |
| Landing FAQ section and FAQ links | At least one FAQ | Display | "If the list is empty, the public landing page MUST omit the FAQ section and its heading/spacing"; `hasFaqs` in site-info |
| Contact fields | Each is optional | Display | "A missing individual value hides only that field." |
| Delivery fee, threshold | `manage-delivery-settings`; fee integer at least 0, threshold integer above 0 | Hard | `.specs/shop-settings/spec.md` |
| Gift-wrap fee | `manage-gift-wrap-settings`; positive integer | Hard | "Zero, negative, fractional, malformed, or missing fee values are invalid" |
| Iran Post tracking prefix | `manage-delivery-settings`; basic URL syntax, `http`/`https` | Hard | "requires basic URL syntax and an `http` or `https` scheme, but v1 MUST NOT make outbound requests" |
| Public contact configuration | `manage-shop-content` | Hard | "The `manage-shop-content` permission governs the public contact/social configuration." |
| Customer SMS | Purchaser's verified account phone snapshotted on the order | Hard | "All customer order SMS MUST be sent to the purchaser's verified account/sign-in phone snapshotted at order creation." (`.specs/notifications/spec.md`) |
| Production SMS | Real adapter and required event/locale configuration | Hard | "production MUST fail configuration validation until a real adapter and required event/locale configuration are supplied." |
| Telegram subscription | Active admin account matched by verified phone | Hard | "A non-admin or disabled account MUST receive a neutral message that the account is not eligible for admin notifications and MUST NOT be subscribed." |
| Admin notification delivery | Admin currently holds the notification type's required permission | Hard | "for which that admin currently holds the notification type's required permission (for example `resolve-payment-reconciliation` for reconciliation items, `moderate-reviews` for review moderation)" |
| Policy copy | Supplied by the product owner before launch | Advisory (release gate) | "all required policy copy is a release-readiness gate and the product owner must approve both locales before production launch" |

---

## 7. Public storefront display dependencies on admin records

All Display kind (nothing is rejected; the section is omitted or shows an empty state).

| Public part | Depends on | Spec sentence and path |
|---|---|---|
| Landing Notes section | At least one scent note referenced by a published perfume | "When no published perfume references any note, or the notes data failed to load, the whole section (heading and spacing) is omitted." (`.specs/landing/spec.md`) |
| Mega menu brands and notes | Brands and notes referenced by at least one published perfume | "Only brands and notes referenced by at least one published perfume appear (published but unavailable counts)." (`.specs/storefront-shell/spec.md`); each panel has "its own concise localized empty message". |
| Landing hero carousel | Eligible (published) perfumes | "With no eligible perfumes, the hero card keeps its heading and button and the carousel row is replaced by a concise localized empty message." (`.specs/landing/spec.md`) |
| Landing Popular tabs | Published perfumes with Popular score above 0 | "an empty tab shows a concise localized message and stays selectable" (`.specs/landing/spec.md`); callers "MUST NOT pad it with another ranking, placeholder perfumes, drafts, or archived perfumes" (`.specs/catalog-browsing/spec.md`) |
| Catalog filters (brand, note, occasion) | Entity ids from the API | "An id that exists but has no published perfume simply yields the empty result state." (`.specs/catalog-browsing/spec.md`) |
| Product card price | At least one enabled size priced | "each product card MUST display a localized 'From [lowest enabled-size price] Toman/تومان' price" (`.specs/catalog-browsing/spec.md`) |
| Brand or note without an image | Image is optional | "Entries without an image render name-only" (`.specs/storefront-shell/spec.md`); the Notes chip shows "an initial-letter badge" (`.specs/landing/spec.md`) |
| Site-info with nothing configured | — | "the response is `{ "hasFaqs": false }` and no shell part renders a placeholder" (`.specs/shop-content/spec.md`) |

---

## 8. Existing statements of "guidance" or "setup warning" behaviour

These are the only sentences found in the audited sources that describe guiding an admin toward a missing prerequisite. None is a hard rule.

1. `docs/architecture/data-model.md`, Content and settings: "Required checkout settings have an explicit configured/completed state; checkout is disabled with an admin-facing setup warning until required fee values are set."
2. `.specs/shop-settings/spec.md`, delivery requirement: "The admin settings UI MUST show whether both settings are configured and valid."
3. `.specs/products/spec.md`, Scenario "Admin publishes an incomplete perfume": "publication is rejected with field-level validation feedback and the perfume remains a draft (or remains in its previous status)".
4. `.specs/products/spec.md`, Scenario "Both languages are required for publication": "the missing localized fields are identified".

Not found in the audited sources: a sentence describing an empty state on an admin list page (Products, Brands, Scent notes, Occasions) that points the admin to what to create first. The admin-shell spec defines only the Dashboard empty-state card ("Your workspace sections will appear in the side menu as they become available.") and lists "Any feature page beyond the placeholder Dashboard, and any admin editing UI" as out of scope. The guidance pattern appears as an owner decision in map #71 (item 8); it is not yet in a spec.

---

## 9. Simple (dialog) versus complex (dedicated page) records

**Finding:** no spec sentence in the audited sources states "dialog" or "dedicated page" for creating or editing any admin record. The dialog-or-page split appears only in map #71's owner decisions (items 6 and 9), which are not in a spec yet. The related sentences found:

- `.specs/shop-content/spec.md`, FAQ: "create an entry through a form" (container not stated).
- `.specs/design-system/component-architecture.md`, line 68: `components/admin/` "Contains admin-specific compositions such as product editing forms, admin table wrappers, and order-status controls." (names "product editing forms"; container not stated).
- `.specs/admin-shell/spec.md`: the only admin dialogs specified are the "session ended" dialog (and the removed sign-out confirm dialog); no create or edit dialog is specified.

Facts available for classifying each creatable record (counts from the specs, not a classification):

| Admin-creatable record | Required inputs per spec | Sub-collections and uploads | Other records it references |
|---|---|---|---|
| Brand | 1 (English name) | 0 to 1 image with fa+en alt text; optional fa alias | none |
| Scent note | 2 (fa label, en label) | 0 to 1 image with fa+en alt text | none |
| Occasion | 2 (fa name, en name); optional icon | none | none |
| Bottle size | A size in ml (global list; 5 seeded) | A price for every published perfume must exist before enabling | all published perfumes |
| Perfume | For publish: fa+en name, fa+en description, gender, temperature, slug, price per enabled size. For draft: none required. | 1 to 10 images (order, primary flag, fa+en alt each); ordered detail rows (4 fields each); notes (at least 1) and occasions (at least 1) as joins; one price row per enabled size | brand, notes, occasions, enabled sizes |
| Discount code | code, percentage 1 to 99, start, end; optional minimum, optional global limit | none | none |
| Role | name, permission set | permission join rows | seeded permissions |
| User or admin account | phone (canonical); names optional; for an admin at least one role | role join rows | roles |
| FAQ entry | fa+en question, fa+en answer | position in an ordered list (drag and drop) | none |
| About content | fa+en excerpt, fa+en body (sanitized rich text) | none | none |
| Policy page (4 fixed) | fa+en body (sanitized rich text), approval | none | none |
| Contact info, messaging and social links | all optional | link rows with a `platform` label | none |
| Shop settings | delivery fee, threshold, gift-wrap fee, tracking prefix | none | none |
| Review | not admin-created (users submit; admins moderate) | n/a | perfume, user |
| Order, payment | not admin-created | n/a | user, cart |
| Wallet adjustment | signed amount and mandatory reason | n/a | user's wallet |

---

## 10. Which prerequisites the starting database satisfies

From `.specs/decision-log.md` ("Initial seed scope") and `docs/architecture/data-model.md`:

| Exists after seed and migration | Does not exist after seed and migration |
|---|---|
| 5 enabled bottle sizes (10, 20, 30, 50, 100 ml) | Brands, scent notes, occasions, perfumes, reviews, FAQs |
| Full permission catalog; `super` role | Delivery fee and free-delivery threshold (`NULL`) |
| Default admin from environment | Gift-wrap fee (`NULL`) |
| Singleton rows `shop_settings`, `shop_contact`, `shop_about`, and one `policy_pages` row per fixed key (policy pages unpublished) | Tracking URL prefix; any contact value; published About or policy copy |

---

## 11. Gaps and ambiguities noticed while auditing (facts, not decisions)

1. **Perfume brand nullability.** The spec requires a brand "when it is published" and the data model lists a "brand reference" on `perfumes` without stating whether it is nullable for drafts. Draft creation "MAY temporarily lack these fields."
2. **Availability on drafts.** The spec gives `available`/`unavailable` to every perfume but only describes marking a *published* perfume unavailable.
3. **Review on a non-published perfume.** The reviews spec does not state which lifecycle states accept a new review.
4. **Admin menu rule.** `.specs/admin-shell/spec.md` says an item renders only when its page exists ("Consequently the shell ships showing the Dashboard only") and lists "no premature pages or flags" under Constitution I. Map #71 owner decision 2 states it supersedes this; the shell spec has not been amended yet.
5. **Permission keys for taxonomy and product forms.** Brands, scent notes and occasions each have a single `manage-*` key. The Products page is gated by `view-products`, creation by `create-products`. No audited spec says what an admin holding the product permissions but not `manage-brands` (or the note/occasion key) sees or can do in a product form.
6. **Product permission granularity.** `publish-products`, `manage-product-availability`, `manage-product-prices`, `manage-product-images` are separate from `create-products` and `edit-products`. The audited specs do not say how a single product form behaves for an admin holding only some of them.
7. **Size activation workflow.** The spec states the rule (all published perfumes priced before a size is enabled) and that an admin can "stage" a size and price; it does not describe the UI for entering prices across perfumes.
8. **Products-list empty-state guidance.** Not in any audited spec (see section 8).
9. **Discount delete.** Not offered; the spec lists "create, edit, enable/disable, and inspect".

## Source index

- `.specs/<name>/spec.md` for: products, inventory, discounts, reviews, cart, wallet, profile, payments, orders, shop-settings, shop-content, admin-accounts, admin-shell, authentication, notifications, catalog-browsing, landing, storefront-shell, audit-log
- `.specs/decision-log.md`, `.specs/constitution.md`
- `docs/architecture/data-model.md`, `docs/adr/0007-database-migration-workflow.md`, `docs/adr/0010-authentication-authorization.md`
- `CONTEXT.md`, `AGENTS.md`, `.specs/design-system/component-architecture.md`
- Map issue #71 owner decisions (read from GitHub; referenced only where stated)
