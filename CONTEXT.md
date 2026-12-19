# Perfume Shop

The language of the shop: who is present, what is sold, and how money and delivery are named.

## People

**Guest**:
A person with no session.
_Avoid_: viewer, visitor

**Logged-in user**:
A person with a session. An admin user is a logged-in user.
_Avoid_: shopper, customer, normal user, buyer

**Admin user**:
A logged-in user who can open the admin panel: an enabled account holding at least one role. In the admin Users list, an account holding no role is labelled "Shopper" (a UI label only, by owner decision for map #191; in prose keep "logged-in user").
_Avoid_: staff

**Super admin**:
An admin user holding the super role, which always has every permission and can never be renamed, reduced or deleted. Only a super admin may grant or remove the super role or act on another super admin's account. The default admin is always a super admin.
_Avoid_: owner, root

**Permission prerequisite**:
A permission another permission cannot be held without (for example "Edit products" needs "View products"). Distinct from a setup-checklist **Prerequisite**.
_Avoid_: permission dependency, implied permission

## Catalog

**Perfume**:
A fragrance in the catalog. Its bottle size is not part of the perfume. The admin navigation item, route and labels say "Products" by explicit owner decision (map #71); everywhere else prefer "perfume".
_Avoid_: product (except the admin "Products" label)

**Setup checklist**:
A non-blocking list shown in an admin list page's empty state of the records to create before the first record of another kind. Each item is a **Prerequisite**; the checklist guides the admin but never prevents creating the record, and servers validate independently.
_Avoid_: onboarding, wizard

**Catalog import**:
An admin action that appends brands, notes, occasions and perfumes from an uploaded file. Within its own kind, a brand, note, or occasion is identified by its English name. An existing one is reused unchanged. An existing perfume (matched by slug) is skipped. The import never updates a record already in the catalog. The admin navigation item and page label say "Import".
_Avoid_: bulk upload, seed, data migration, CSV import (CSV is one possible file shape, not the name)

**Import preview**:
The read-only report, shown before anything is written, of what a catalog import would create, reuse, skip or leave out, and what each new perfume will look like, including whether it will be published or a draft.
_Avoid_: dry run, staging, draft import

**Import commit**:
The confirmed write of the valid subset from an import preview. Each created record is written on its own and gets its own audit event.
_Avoid_: apply, execute, save import

**Mention**:
A perfume's reference to a brand, scent note or occasion by its English name alone, in an import file. A mention never describes the record; a brand mentioned only by name is created only when a perfume that mentions it is created.
_Avoid_: link, reference

**Description**:
An entry in an import file's list of brands, scent notes or occasions that supplies a record's attributes (a Persian name, an image and its alt texts). Descriptions of one new name are combined; two different values for the same attribute make that name unusable.
_Avoid_: definition, record

**Skipped**:
The outcome of an existing perfume in a catalog import: its slug is already taken, so nothing is written and the existing perfume is untouched. An existing brand, scent note or occasion is instead **reused**.
_Avoid_: duplicate, ignored

**Left out**:
The outcome of an import entry that cannot be created because of an error in the file or because a record it needs is itself left out. It is reported with the reason and where in the file to look; the rest of the file is unaffected. An incomplete but valid perfume is not left out: it becomes a draft.
_Avoid_: rejected, failed (a record that was valid but could not be saved is **failed**)

**Bottle**:
One perfume in one bottle size. A cart line represents one unique perfume-size combination and has an integer quantity from 1 through 5. Adding the same combination increments the existing line up to 5; a different size is a separate line. At quantity 1, the decrement control is a trash/remove action. The single cart is browser-local for seven days after its last save and independent of login state. It is not owned by an account, does not merge or synchronize, and is unchanged across sign-in/sign-out; the authenticated account completing checkout owns the resulting order. People sharing the same browser profile see the same cart.
_Avoid_: SKU, variant, line item

**Brand**:
A house defined by an admin user. A perfume belongs to one brand. A brand has an English official name, may have a Persian display alias, and may have one uploaded image with localized alt text. Brands have no archive state. An admin may permanently delete a brand only while no perfume references it; once referenced, it becomes permanent and edit-only — never hard-deleted, never archived.
_Avoid_: designer, label

**Note**:
A scent impression defined by an admin user, with Persian and English labels and an optional uploaded image with localized alt text. A perfume has one or more notes. Notes have no archive state. An admin may permanently delete a note only while no perfume references it; once referenced, it becomes permanent and edit-only — never hard-deleted, never archived.
_Avoid_: accord, ingredient

**Occasion**:
A reusable product label, such as everyday or evening, with Persian and English display names. Occasions have no archive state. An admin may permanently delete an occasion only while no perfume references it; once referenced, it becomes permanent and edit-only — never hard-deleted, never archived.
_Avoid_: use-case tag

**Popular**:
A perfume's standing based on a rolling 30-day score: each unique perfume-detail view contributes 1.0 point and each unique search-result appearance contributes 0.2 points. Count at most one detail-view event per perfume per visitor/session per calendar day, and at most one search-result appearance per perfume per normalized query and visitor/session per calendar day. Exclude identified bots/crawlers; ties use most recent qualifying Popular event, publication timestamp descending, then slug ascending.
_Avoid_: trending, favorite

**Best seller**:
A perfume's standing from the all-time number of bottle lines in orders with verified successful payment that have been neither cancelled nor fully refunded. This is a bottle-quantity metric, not merely the number of orders containing the perfume. Ties use most recent qualifying paid order, publication timestamp descending, then slug ascending.
_Avoid_: most seller

**Visitor ID**:
A random anonymous identifier stored in the browser and used only to deduplicate Popular events. It identifies a browser, never a person or account, and is not a Guest or Logged-in user.
_Avoid_: user ID, device fingerprint, session ID

**Favorite**:
A perfume a logged-in user has saved.
_Avoid_: wishlist, like

**Suggested**:
A perfume's standing based on the current count of active favorites from logged-in users, with at most one active favorite per user/perfume. Ties use most recent active favorite creation, publication timestamp descending, then slug ascending. This is distinct from Popular and Best seller.
_Avoid_: recommended (unless recommendation logic is separately defined)

**Unavailable**:
A perfume an admin user has withdrawn from purchase. It remains visible in catalog, search, and its product page, but cannot be added to a cart/order. Existing cart lines remain visible with a warning and block checkout until removed. It is not a stock count.
_Avoid_: out of stock

**Review**:
A logged-in user's ranking and text about one perfume. It stays hidden until an admin user verifies it.
_Avoid_: rating, comment, testimonial

**Moderation queue**:
The pending reviews waiting for an admin to verify or reject them, oldest first. Verifying, rejecting and hiding are the only moderation decisions; rejected and hidden reviews are final.
_Avoid_: inbox, review backlog

**Ranking**:
A whole number from 1 to 5 on a review.
_Avoid_: score, stars, rating

**Average ranking**:
The mean of a perfume's verified rankings, shown as five stars.
_Avoid_: score, rating

## Money and delivery

**Toman**:
The shop's unit of money. V1 sells and delivers within Iran only. Money is stored and calculated as integer Toman values.
_Avoid_: Rial

**Wallet**:
A ledger-backed Toman balance held for a logged-in user. Posted balance, active held funds, and available-to-spend balance are shown separately; available-to-spend equals posted balance minus active holds.
_Avoid_: credit, account balance

**Wallet transaction**:
A recorded increase or decrease of a wallet, with a direction and a reason.
_Avoid_: split payment, partial payment

**Wallet adjustment**:
A wallet transaction an authorized admin posts by hand to add to or deduct from a wallet, always with a reason the shopper can read. It never changes an earlier transaction, never sets a balance directly, and never spends held funds.
_Avoid_: balance edit, manual top-up, correction

**Payment**:
The settlement of an order's full payable amount in one moment. It may use the wallet, the payment’s original gateway (Zarinpal or Zibal), or both together. Provider outcomes are normalized by the internal payment-provider contract; only verified, matched success settles an order.
_Avoid_: split payment, partial payment

**Wallet hold**:
The wallet portion set aside for a pending order before/during payment attempts. It is not a posted wallet transaction, but it reduces funds available for another order. A failed gateway attempt leaves the order in `pending_payment`, keeps the posted balance unchanged, and leaves the hold active. The hold is consumed on timely successful settlement; it is released atomically when the shopper directly cancels the pending order or the order expires, even if an external payment result remains uncertain. Reconciliation records remain separate and do not extend the hold.
_Avoid_: inventory reservation, stock reservation

**Discount code**:
An admin-defined percentage reduction from 1% to 99%, applied only to merchandise subtotal and rounded down to whole Toman. Codes are case-insensitive after trimming, cannot be stacked, and allow at most one successful paid order per user. Pending orders reserve use/limit capacity until safely released or consumed.
_Avoid_: coupon, voucher

**Promotion**:
An admin-defined, automatic percentage markdown from 1% to 99% on perfumes, active only between its required start and end times. It has exactly one target: all products, specific perfumes, a brand, a note, an occasion, a gender, or a temperature. A shopper never enters it. Promotions never stack: for each perfume, the matching promotion with the highest percentage wins. Whether it also appears as a marquee banner or a slider card on the landing page is the admin's choice.
_Avoid_: sale, deal, coupon, automatic discount code

**Promoted price**:
A perfume's price for one bottle size after its winning promotion: the **list price** minus the list price times the percentage, with that saving rounded down to whole Toman. A perfume with a promoted price is a **promoted item**. A discount code never discounts a promoted item's line.
_Avoid_: sale price, compare-at price

**List price**:
A perfume's admin-set price for one bottle size before any promotion.

**Refund**:
A full-order repayment managed by an admin in v1. It is sent either as one wallet credit or as a manual bank-card/IBAN transfer outside the app. The admin chooses the destination; for a bank transfer the user then provides **refund details**, and full destination values are encrypted at rest, retained with the refund record for future operational reference, and accessible only to refund-authorized admins. Access is audited, the value is never logged, and CVV/PIN/authentication data is never collected. Gateway authentication data such as CVV is never collected. Once completed and recorded, the order enters `refunded`; partial refunds and provider refund APIs are out of scope.
_Avoid_: partial refund

**Refund details**:
A card number or IBAN (Sheba) and the account holder's name that a user gives so the shop can send money back by bank transfer, for a refund or a manual return. Stored only encrypted; admins reveal it one audited read at a time.
_Avoid_: bank info, payout account

**Manual return**:
Money the gateway kept for an order that had already ended, or a duplicate charge, sent back by the shop through a reconciliation case. It never changes the order's state and is not a refund.
_Avoid_: refund (for this case), chargeback

**Delivery charge**:
The amount charged for delivery and stored on an order. An authorized admin configures both a delivery fee and a free-delivery threshold. Both must be set before order creation is enabled; the application must not invent defaults. Delivery is free when merchandise subtotal after discounts meets or exceeds the threshold. Gift wrapping and delivery itself are excluded from this qualifying subtotal. The amounts are runtime admin configuration, not hardcoded product rules.
_Avoid_: shipping rate, postage

**Gift wrap**:
Optional paid wrapping of an order. An authorized admin configures the fee, and the fee is added to the order total when selected. The exact fee is snapshotted on the order. Discount codes apply only to merchandise subtotal and do not discount gift wrapping or delivery.
_Avoid_: packaging fee

**Payment intent**:
One thing to be paid through the gateway: either the gateway remainder of one pending order or one wallet top-up. It owns the payment deadline and the count of shopper-initiated redirects (at most three). A wallet-only order has no payment intent. A user may have several top-up intents open at once.
_Avoid_: payment session, checkout session

**Payment attempt**:
One shopper-initiated redirect to the gateway under a payment intent, identified by the gateway's authority. Only the latest attempt of an intent is current; earlier ones are superseded and can never settle the intent.
_Avoid_: transaction, retry

**Reconciliation case**:
A manual, audited review of a payment outcome the system could not settle automatically: unknown, late, superseded-but-successful, or duplicate. It never holds funds, never reopens an order, and never triggers a second provider verification call. It ends in a recorded outcome: a one-time wallet credit (late top-up), a manual external return of the money the gateway actually received, or "no money received".
_Avoid_: dispute, chargeback

**Checkout quote**:
A server-issued, single-use confirmation token valid for five minutes, bound to the shopper, cart lines, prices, address, locale, discount result, delivery and gift-wrap settings, and the complete payable total. A quote that is expired, used, or computed against older settings cannot create an order.
_Avoid_: estimate, cart total

## Orders

**Address**:
An Iranian delivery place saved on a logged-in user. It includes a province chosen from Iran's 31 provinces, a free-text city, a 10-digit postal code, full address text, an optional user-facing label, and a required valid recipient phone. At most one of a user's addresses may be the default, but a user may have no default address. An order stores a snapshot of its selected address and recipient phone; checkout may override the recipient phone for that order without changing the saved address. The logged-in user's order-contact phone is a separate field.
_Avoid_: shipping address

**Purchaser**:
The logged-in user who places an order. The order keeps their names and their verified phone as they were at checkout; every order SMS goes to that phone.
_Avoid_: customer, buyer

**Recipient**:
The person an order is sent to: given name, family name and mobile. The recipient may be someone other than the purchaser; order SMS never goes to the recipient.
_Avoid_: buyer, customer

**Order**:
A logged-in user's purchase of bottles for one recipient and one address.
_Avoid_: purchase, checkout

**Active destination**:
Where an order is actually sent: the latest correction an admin made before shipment, otherwise the address and recipient captured at checkout. The checkout values always stay readable.
_Avoid_: current address, shipping address

**Payment label**:
The shopper-facing one-line summary of an order's money (Awaiting payment, Under review, Paid, Not paid, Refund pending, Refund details needed, Refunded). It is not the order state.
_Avoid_: payment status (for the label), order status

**Needs action**:
The admin queue of orders the shop must act on now: paid orders waiting to be processed and cancelled orders whose refund is not finished. Orders with a pending cancellation request are flagged there but decided on the Cancellation requests page.
_Avoid_: to-do, backlog

## UI and design system

**Admin surface**: The administrator-facing UI. It uses the default shadcn-vue visual
contract and base components.
_Avoid_: storefront theme, branded theme

**Storefront surface**: The customer-facing shop UI. It uses the Figma-derived design
system and its isolated tokens for light and dark modes.
_Avoid_: admin theme

**Admin gate**: The server check in front of every admin address. It lets only an enabled
account holding a role through; everyone else gets the same 404 as an unknown page, so the
admin panel's existence is not revealed.
_Avoid_: admin login redirect, forbidden page

**shadcn primitive**: A reusable base component in `app/components/ui/`, generally built
on Reka UI where interactive behavior is needed. It provides shared semantics, keyboard
interaction, and accessibility behavior.
_Avoid_: copied component, custom clone

**Design-system component**: A Figma-aligned reusable storefront component in
`app/components/design-system/` composed from existing primitives and shared tokens.
_Avoid_: forked primitive

**Design token**: A named shared visual value/role extracted from Figma and represented by
a canonical CSS custom property with a Tailwind CSS v4 theme mapping. The literal value is
owned in one place; theme aliases do not duplicate it.
_Avoid_: scattered style literal

## Public content and notifications

**Shop content**: The small, constrained set of editable bilingual About content, FAQ entries/order, policy-page copy, contact fields, and social links. Page layouts and the homepage's section order are fixed in code; there is no general page builder.
_Avoid_: page builder, arbitrary CMS widgets

**Blog**: The storefront editorial section (`/blog`, `/en/blog`) publishing fragrance education and perfume buying guides in Persian and English, attributed to Peyda rather than individual authors.
_Avoid_: journal (as a domain term), news, magazine

**Article**: One bilingual editorial piece in the Blog, holding paired Persian and English versions behind one shared URL slug, one Blog category, and one cover image, where each language publishes and unpublishes independently.
_Avoid_: post, blog post, story

**Blog category**: A flat editorial grouping of Articles with Persian and English names, distinct from Perfume brands, scent notes, and occasions. An Article belongs to at most one Blog category, which is required to publish and deletable only while no Article references it.
_Avoid_: tag, topic, catalog category

**Contact message**: A short message a guest or logged-in user sends the shop from the Contact page (given name, family name, phone, text). It is `new` until an admin marks it `handled`; the shop answers outside the app, never in it. Its personal details are removed after a fixed retention period, leaving only metadata. It raises one admin notification that never carries the sender's details.
_Avoid_: support ticket, inquiry, chat

**Admin notification**: A persisted in-system notification pointing to an actionable order, cancellation request, payment reconciliation item, pending refund, or review moderation task. It always appears in the inbox of every admin allowed to act on it; external channels such as Telegram are additional and are not an authorization mechanism.
_Avoid_: admin SMS, admin email

**Admin notification channel**: A way besides the inbox that admin notifications reach an admin. Telegram and browser push are the v1 channels. Each admin turns each channel on or off for themselves; a channel the shop has not set up, has switched off, or that keeps failing receives nothing until it works again.
_Avoid_: notification provider (for the admin's choice), subscription (for the on/off choice)

**Telegram admin subscription**: A link between an active admin account and a Telegram sender/chat established only after ownership of the phone is verified and matches that admin's canonical phone. A raw typed phone number alone is not proof of ownership.
_Avoid_: Telegram login

**Admin push device**: One browser in which an admin has turned on push notifications for the admin panel. An admin may have several devices; each receives its own copy of every notification the admin may see, and a browser belongs to at most one admin at a time. Signing out in that browser removes it; a session simply expiring does not.
_Avoid_: push token, installation

**Customer order SMS**: An SMS notification for an agreed order/payment/refund state transition. It is distinct from authentication OTP SMS. Order-state SMS notifications are sent to the purchaser's verified account/sign-in phone, never automatically to the delivery recipient phone.
_Avoid_: OTP notification

## Notifications and cancellation decisions

- Customer order SMS goes to the purchaser's verified account phone, not the delivery recipient phone.
- Every saved bilingual FAQ is immediately public; V1 has no FAQ draft/hidden/publish states. Admins may delete all FAQs; topic coverage is editorial and is not enforced by the application. The initial installation starts with an empty FAQ list; FAQs are never created by database seeds.
- The landing hero carousel lists the top Popular perfumes (up to 10), filled with the newest published perfumes when fewer are eligible (a hero-only exception), and has no admin selection/reordering UI.
- A shopper cannot withdraw a submitted cancellation request for a paid/processing order; it remains until admin approval/rejection. A `pending_payment` order can be directly cancelled by its owner without admin approval (this is not a request workflow); if not cancelled or settled, it expires at its payment deadline.
- A shopper cannot edit/delete pending or verified reviews. Admins with `moderate-reviews` may hide a verified review with a reason; hidden reviews are preserved for history and removed from public results and averages.
- Telegram subscriptions are self-managed through the bot, one active Telegram binding per admin, with ownership re-verification for rebind.

## Round 7 decisions (2026-10-16)

- Admins may delete all FAQs. If none exist, the storefront omits the FAQ section entirely; required FAQ topic coverage is not enforced. The initial installation starts empty and FAQ rows are never seeded. No seed/deploy process creates FAQ content; only admins add FAQs through the admin UI.
- Runtime/tooling: Node.js 24 LTS, pnpm 12 pinned in `package.json`, `justfile` as the human-facing task runner, Docker Compose on a Linux VPS for the app, notification worker, PostgreSQL, RustFS, GlitchTip and Caddy. Compose also includes one-shot ops services for application migrations/seeds/storage initialization and separate GlitchTip DB initialization. Caddy proxies shop/media/errors domains with Let’s Encrypt automatic HTTPS and persistent certificate state. Self-hosted GlitchTip is the approved exception-monitoring product in Compose; the app remains functional if it is temporarily unavailable.
- Database prep command sequence: ensure database exists (never drop/reset), apply committed pending migrations only, run only unapplied versioned/idempotent seeds, prepare Nuxt generated types and run typecheck. Drizzle infers model types from source schema; no Prisma-style client generation exists. Migration generation stays a separate reviewed operation.
- Nuxt I18n strategy is `prefix_except_default`: Persian default is unprefixed, English uses `/en/...`. Persian UI uses Jalali dates; English UI uses Gregorian dates; persisted timestamps are UTC and business deadlines use Asia/Tehran. Money is integer Toman with localized currency labels.
- Figma image pipeline: server-mediated uploads, max 10 MiB, real file validation, private staging bucket for drafts, public bucket only for approved/published images, public browser media URL separated from internal RustFS endpoint, and a least-privilege app S3 identity distinct from RustFS root credentials.
- Anonymous Popular events use random visitor IDs (no fingerprinting), daily deduplication per visitor/product/event kind, 35-day retention, bot filtering, no full IP retention, and must be disclosed in the privacy policy.
- Notification delivery uses a PostgreSQL transactional outbox and a separate worker container. SMS/Telegram transport gets bounded five-attempt backoff; external delivery may rarely duplicate if a provider accepts a message but its response is lost. Payment verification remains one request per callback/attempt, without retries or polling.
- Operational target: self-hosted monitoring, encrypted PostgreSQL backups off the VPS, PostgreSQL point-in-time recovery target ≤1 hour, 7 daily / 4 weekly / 12 monthly backup retention, monthly restore drill, RTO ≤4 hours. SEO targets: LCP ≤2.5 s, INP ≤200 ms, CLS ≤0.1 at p75; Lighthouse mobile baselines ≥85 performance, ≥95 accessibility, ≥95 SEO on critical routes.
- The production SMS provider is Kavenegar behind the provider-agnostic SMS adapter; production cannot be launched with the disabled/mock adapter.

## Current operations and deployment decisions

- Self-hosted monitoring is GlitchTip with structured/redacted JSON logs and health checks; no Prometheus/Grafana stack is required. GlitchTip DB initialization/start is best effort and cannot block app startup, CI, or deployment. Caddy is the public ingress with Let’s Encrypt automatic HTTPS and persistent certificate state. External off-host backup destination is optional and non-blocking; never claim RPO/RTO active before configure-and-restore validation.

## Locale formatting

- `fa` is the default unprefixed locale; Persian uses Persian digits for visible amounts, counts, phone display, and dates, with Jalali dates and explicit `تومان` currency labels.
- `en` uses `/en/...` paths, Western digits, Gregorian dates, and explicit `Toman` currency labels.
- Store timestamps as UTC; apply `Asia/Tehran` only for configured business-time rules and their display. Store money as integer Toman.
- A product card shows localized “From/از [lowest enabled-size price] Toman/تومان”; the product detail shows the selected size's price.

## Round 15 clarifications

- **SMS provider interface**: application/auth/notification code calls a stable provider-agnostic interface with semantic event, locale, recipient and typed variables. An external provider adapter may map event+locale to provider-managed templates with at most three tokens; a future in-house adapter may render approved localized message text itself. The production provider is Kavenegar; provider configuration is not managed through the shop admin UI.
- **Admin notification read state**: each admin has their own read/unread state for shared actionable inbox notifications. Marking a notification read does not resolve its task or change another admin's unread count.
- **Product descriptions**: bilingual plain text with preserved line breaks; no rich text/HTML in v1.
- **Iran Post tracking**: one global configurable URL prefix/template (example `https://tracking.post.ir/q=`); append the URL-encoded per-order tracking code to form the link. No postal API or outbound TLS/availability checks in v1.
- **Checkout quote**: delivery fee, threshold or gift-wrap fee changes invalidate outstanding five-minute quotes and require fresh explicit total confirmation.

## SMS provider configuration

The **dev adapter** (`NUXT_SMS_PROVIDER=mock`) is the default in `local` and `test`: it sends nothing and, only there, lets `otp/request` return the **test code** so the sign-in form fills the boxes. An unset or blank `NUXT_SMS_PROVIDER` means the dev adapter in `local`/`test` and `disabled` elsewhere; an explicit value always wins. "In-house adapter" below means the future *production* renderer of localized message text, not the dev adapter.

The SMS contract is provider-agnostic. For an external provider with provider-managed templates, configure locale/event template names or IDs through provider-specific server-only environment settings (for Kavenegar, the template names); send at most three scalar token values per provider-template request. A future in-house adapter may render approved bilingual message content itself behind the same `SmsProvider` interface, without changing authentication/notification services. Do not add an admin UI for template text. The SMS vendor remains intentionally deferred; production must reject a disabled/mock adapter and validate the selected adapter’s required locale/event configuration.

## Storefront shell

**Storefront shell**: The frame around every storefront page: `default` layout, desktop header or mobile top bar plus bottom tab bar, footer (which hosts the storefront language and theme switches), global sign-in dialog host and Toaster. Specified in `.specs/storefront-shell/spec.md`.
_Avoid_: chrome, layout (alone)

**Site info**: The public, read-only feed (`GET /api/v1/public/site-info`) of configured contact data (including an optional maps link), messaging/social links and `hasFaqs`. It feeds the Contact page and decides which footer parts and FAQ links appear.
_Avoid_: settings, shop info

**Auth slot**: The fixed-size region of the header (and the fourth mobile tab) that shows a neutral skeleton on shared-cached pages until the single client session read settles to Login or the avatar.
_Avoid_: login area

**Shop mega menu**: The desktop-only Brands/Notes/Popular drop-down opened from the header's Shop item, fed by `GET /api/v1/catalog/menu`.
_Avoid_: catalog dropdown

**Surface selector**: The path-derived `data-surface="storefront|admin"` attribute on `<html>` that scopes the `--shop-*` tokens and the storefront bridge.
_Avoid_: theme class


## Sign-in and auth shell

**Sign-in dialog**: The one global modal, mounted in the storefront `default` layout and opened only through `useSignInDialog().open({ intent? })`, where every visitor (shopper or admin) enters a phone number and then a five-digit code. Specified in `.specs/authentication/spec.md`.
_Avoid_: login page, auth page, shared sign-in page

**Sign-in page**: The thin `/sign-in` (`/en/sign-in`) route that renders the same component inline as a card, used for deep links and as the redirect target for private user routes.
_Avoid_: login route

**Sign-in intent**: A guest-gated action (`favorite`, `review` or `checkout`) carried through sign-in and executed exactly once afterwards; discarded on dismissal, sign-out or after 30 minutes.
_Avoid_: pending action, post-login redirect

**Session read**: `GET /api/v1/auth/session`, the only way the browser learns who is signed in; always 200, `{ loggedIn: false }` for a guest, otherwise display names, `isAdmin` and UX-only permission keys.
_Avoid_: whoami, current user endpoint

**Test code**: The active OTP returned as `testCode` by `otp/request` only when the dev (mock) SMS adapter runs with `APP_ENV` of `local` or `test`.
_Avoid_: dev OTP, OTP autofill in production

**Shared-cached page**: A public SEO page served from Nitro's `swr` cache whose HTML is identical for every visitor and never contains session data (contrast with **Private page**: uncached SSR, `private, no-store`, noindex).
_Avoid_: static page, prerendered page

## Audit log

**Audit event**:
One append-only record of an administrative change or a sensitive read: who did it, what it was, what it touched, when, and the outcome. Shoppers' own actions are not audit events; they live in the order's own history.
_Avoid_: log line, activity entry

**Action key**:
The stable `entity.verb` name an audit event carries (for example `product.publish`). It is not a permission key, and stored keys are never renamed.
_Avoid_: event type, permission

**Action group**:
The admin-panel menu group (Catalog, Sales, Merchandising, People, System) an action key is filed under on the Audit log page. An action key the page does not know is shown raw under "Other".
_Avoid_: category

**Event sentence**:
The one-line reading of an audit event on the Audit log page ("Sara Ahmadi changed the delivery fee from 50,000 to 60,000 Toman"). Only some actions have one; the rest show their label and a change count.
_Avoid_: description, message

## Dashboard and analytics

**Dashboard module**:
One card on the admin Dashboard that an admin user can add, remove, resize among its allowed sizes, and reorder. An admin user is offered only the modules whose data they may see.
_Avoid_: widget, tile, panel

**Dashboard layout**:
One admin user's own choice of Dashboard modules, their order, their sizes, whether each fills the space left in its row, and the date range each module shows. Each module appears in it at most once. It follows the account across devices; a new admin user starts from the default layout and may reset to it. On a phone the same order is shown in one column.
_Avoid_: dashboard config, workspace

**Needs attention**:
The Dashboard module, always first and never removable, that counts the work queues waiting on the shop now: payments needing review, refunds awaiting completion, paid orders awaiting processing, cancellation requests, reviews awaiting moderation and contact messages. An admin user sees only the queues whose pages they may open; each count matches that page's menu badge. It differs from **Needs action**, which is the Orders page's own queue.
_Avoid_: alerts, to-do, inbox

**Chart style**:
One admin user's choice of how every admin chart is drawn: **Soft**, **Glow** or **Pro**. It is picked next to Customize on the Dashboard and applies to the Dashboard, the Reports page and the analytics on other admin pages, on every device. It changes only how charts look, never the numbers or what they mean, and it is separate from the light/dark theme.
_Avoid_: theme, skin, chart theme

**Metric**:
One number about the shop with exactly one definition (for example net revenue), shown the same way wherever it appears: a Dashboard module, a report, or the admin page its data belongs to.
_Avoid_: KPI, stat, measure

**Report**:
A view of the shop over a chosen time range, made of metrics and their breakdowns, on the admin Reports page.
_Avoid_: analytics page, insight

**Net sales**:
What customers paid in a period (perfumes after Promotions and discount codes, plus delivery and gift wrap, from the wallet or the bank) minus that period's reversals. A closed day's net sales never change.
_Avoid_: revenue, income, turnover, total sales

**Reversal**:
A paid order being cancelled, counted on the Tehran day it was cancelled and subtracted from that day's net sales. Completing the order's refund later does not change net sales again.
_Avoid_: refund (a refund is the money returned, recorded separately), return, chargeback

**Business calendar**:
The calendar every metric is grouped by, in both languages: Tehran days (00:00–24:00 Asia/Tehran), Saturday-to-Friday weeks, Jalali months, and years starting at Nowruz. Persian shows each period in Jalali; English shows the same period as its Gregorian date range, so both languages report identical numbers.
_Avoid_: fiscal calendar, locale calendar
