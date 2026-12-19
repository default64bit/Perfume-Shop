# admin-audit-log

## Scope

Phase: **v1**. This feature is included in the first release.

Covers the admin **Audit log** destination (`/admin/audit-log`, `/en/admin/audit-log`; nav key and route `audit-log`, page permission `view-audit-log`, System group of the side menu): the read-only, newest-first feed of audit events, its filters, its cursor paging, the per-event sentence and Details panel, the action-key registry that gives every key a group and a label, and the three `GET /api/v1/admin/audit-log*` reads. The page is currently an `AdminPlaceholderPage`.

What is recorded, how it is stored, the append-only rule, redaction and retention are owned by `.specs/audit-log/spec.md` and are not changed here. Page permissions and the menu are owned by `.specs/admin-shell/spec.md`; Persian/English, digits, calendars and `Asia/Tehran` by `.specs/localization/spec.md`.

Source decisions: wayfinder map "Map: admin Shop settings and Audit log pages" (GitHub #252) and its tickets: Audit events as written today (#253, findings on branch `research/audit-events-catalog`), Audit action keys (#255), Audit event detail (#256, prototype on branch `prototype/audit-event-detail`), Audit log list (#257) and Audit sentences (#259). Decision record: `.specs/decision-log.md` ("Admin Audit log page").

## Purpose

Let an admin who holds `view-audit-log` answer "who changed what, and when?" in plain words: find the events of one day, one admin, one area of the panel or one record, read each as a sentence, and open the exact recorded change when the sentence is not enough, without ever editing, exporting or exposing protected values.

## Terms

The glossary entries are in `CONTEXT.md` (section "Audit log").

- **Audit event**: one row of `admin_audit_events` (append-only): actor, action key, entity type and id, outcome (`success`, `denied` or `failed`), change summary (jsonb), reason, request (correlation) ID and creation time.
- **Action key**: the stored `entity.verb` string of an event (`product.publish`, `shop_settings.update_delivery`). Stored keys are never renamed; the mixed hyphens and underscores of today's keys (`bottle-size.*`, `shop_settings.*`) stay as they are and the registry absorbs them.
- **Action group**: one of the five side-menu groups: **Catalog**, **Sales**, **Merchandising**, **People**, **System**. The label **Other** is not a group: it only marks an unknown key.
- **Registry**: the one static table that knows what action keys mean: key, group, `en` and `fa` label, and an optional sentence.
- **Event sentence**: the one-line reading of an event ("Sara Ahmadi changed the delivery fee from 50,000 to 60,000 Toman"). Fifteen actions have one; every other action shows its **label**, the actor and a change count (the **fallback**).
- **Change row**: one line of the Details panel, a before → after pair or a single recorded value, produced from the change summary.
- **Target**: the user, role, order or perfume an event is about, named in the sentence and the chip by a per-page batched lookup.

## Requirements

### Requirement: Page, access and layout

`/admin/audit-log` renders, on the default shadcn admin surface, an `AdminPageHeader` "Audit log" and, below it, the filter toolbar, the feed and the pager, all inside one centered column (`mx-auto w-full max-w-3xl`, the width of the Shop settings page). An admin without `view-audit-log` gets the 404 of the admin gate (`.specs/admin-shell/spec.md`); every `GET /api/v1/admin/audit-log*` call answers 401 or 403 without it. `view-audit-log` is all-or-nothing: any holder sees every event of every group and actor. No new permission key.

The feed is a list of **day sections**, newest day first. A section has a heading with the day (Jalali in `fa`, Gregorian in `en`, `Asia/Tehran` day boundaries, locale digits) and an ordered list of event cards, newest first. There is no sort control and no table columns. A day that spans two pages repeats its heading at the top of the next page. The page is read-only: it has no create, edit, delete, export or retry-the-action control.

#### Scenario: Admin without the permission

- **GIVEN** an admin who holds `view-orders` but not `view-audit-log`
- **WHEN** they open `/admin/audit-log` or call `GET /api/v1/admin/audit-log`
- **THEN** the page is the admin gate's 404 and the call answers `403 forbidden`; a guest's call answers `401 unauthenticated`

#### Scenario: Events grouped by day

- **GIVEN** events at 23:50 Tehran time on day D and at 00:10 Tehran time on day D+1 (which is 20:40 UTC on D, same UTC date as the first)
- **WHEN** an admin opens the page
- **THEN** the D+1 event appears under the D+1 heading above the D heading, even though both share a UTC date

### Requirement: Event card

Each card shows, in this order:

1. The **sentence**, or, for an action without one, the **fallback**: the label in medium weight followed by the muted actor and change count ("Product updated · Sara Ahmadi · 3 changes"; "1 change"; "No recorded changes" when the count is 0).
2. A footer with the **time** (`HH:mm` in `Asia/Tehran`, locale digits) at the end and, when the event has a reason, the reason in quotes (`“…”`), wrapped, never truncated.
3. A small dot on the timeline edge: neutral for `success`, red for any other outcome. Any event whose outcome is not `success` also shows a **badge** with the outcome word ("Denied", "Failed"); colour is never the only signal.
4. A **Details** button with a chevron.

The actor is the actor's given and family name; an actor without a name is shown by phone number (local form, `dir="ltr"`, as on Shop settings); an event with no actor (the system actor) reads **System** («سیستم»). All dynamic text (names, reasons, tracking codes, keys) is rendered as plain text, never as HTML, and isolated with `<bdi>` so mixed-script values do not reorder the sentence in RTL.

`success` events are written in the mutation's own transaction; `denied` and `failed` events are recorded from the API error handler (`.specs/audit-log/spec.md`, "Failed attempts are recorded safely", implemented). The page renders them with the red dot and badge.

#### Scenario: Denied event

- **GIVEN** an event whose outcome is `denied`
- **WHEN** it is listed
- **THEN** its card has a red dot and a badge reading "Denied" («رد شده»), and its sentence or fallback is unchanged

#### Scenario: System actor

- **GIVEN** a `telegram-binding.stop` event with no actor
- **WHEN** it is listed
- **THEN** the card names the actor "System" and shows the label "Telegram alerts stopped" with its change count

#### Scenario: Actor without a name

- **GIVEN** an actor whose given and family names are empty
- **WHEN** their event is listed
- **THEN** the card shows the actor's phone number in its place, left-to-right

### Requirement: Action-key registry

One static registry (a `shared/` constant, usable by server and client) is the only place that knows what action keys mean. Each entry has: the key, its **group**, an `en` label and an `fa` label (vue-i18n messages in `en.json` and `fa.json`), and optionally a sentence (next requirement) and the rules for its target and Open link. Labels read as short past-tense events ("Product published").

The registry covers the 62 keys the code writes today (the 61 listed before the Catalog import effort plus `catalog.import`):

| Group | Key | `en` label | `fa` label (drafted, unapproved) |
| --- | --- | --- | --- |
| Catalog | `catalog.import` | Catalog imported | کاتالوگ وارد شد |
| Catalog | `product.create` | Product created | محصول ایجاد شد |
| Catalog | `product.update` | Product updated | محصول ویرایش شد |
| Catalog | `product.publish` | Product published | محصول منتشر شد |
| Catalog | `product.archive` | Product archived | محصول بایگانی شد |
| Catalog | `product.restore` | Product restored | محصول بازیابی شد |
| Catalog | `product.availability` | Product availability changed | قابلیت خرید محصول تغییر کرد |
| Catalog | `brand.create` | Brand created | برند ایجاد شد |
| Catalog | `brand.update` | Brand updated | برند ویرایش شد |
| Catalog | `brand.delete` | Brand deleted | برند حذف شد |
| Catalog | `scent-note.create` | Scent note created | نت رایحه ایجاد شد |
| Catalog | `scent-note.update` | Scent note updated | نت رایحه ویرایش شد |
| Catalog | `scent-note.delete` | Scent note deleted | نت رایحه حذف شد |
| Catalog | `occasion.create` | Occasion created | مناسبت ایجاد شد |
| Catalog | `occasion.update` | Occasion updated | مناسبت ویرایش شد |
| Catalog | `occasion.delete` | Occasion deleted | مناسبت حذف شد |
| Catalog | `bottle-size.create` | Bottle size created | اندازه بطری ایجاد شد |
| Catalog | `bottle-size.enable` | Bottle size enabled | اندازه بطری فعال شد |
| Catalog | `bottle-size.disable` | Bottle size disabled | اندازه بطری غیرفعال شد |
| Catalog | `bottle-size.delete` | Bottle size deleted | اندازه بطری حذف شد |
| Catalog | `bottle-size.prices` | Bottle size prices changed | قیمت‌های اندازه بطری تغییر کرد |
| Sales | `order.start_processing` | Order processing started | پردازش سفارش آغاز شد |
| Sales | `order.ship` | Order shipped | سفارش ارسال شد |
| Sales | `order.deliver` | Order delivered | سفارش تحویل داده شد |
| Sales | `order.update_tracking` | Order tracking code updated | کد رهگیری سفارش به‌روزرسانی شد |
| Sales | `order.correct_delivery` | Order delivery details corrected | اطلاعات تحویل سفارش اصلاح شد |
| Sales | `cancellation_request.approve` | Cancellation request approved | درخواست لغو تأیید شد |
| Sales | `cancellation_request.reject` | Cancellation request rejected | درخواست لغو رد شد |
| Sales | `refund.choose_bank_transfer` | Bank transfer chosen for a refund | بازپرداخت با انتقال بانکی انتخاب شد |
| Sales | `refund.wallet` | Refund sent to the wallet | بازپرداخت به کیف پول انجام شد |
| Sales | `refund.switch_to_wallet` | Refund switched to the wallet | بازپرداخت به کیف پول تغییر یافت |
| Sales | `refund.record_transfer` | Refund bank transfer recorded | انتقال بانکی بازپرداخت ثبت شد |
| Sales | `refund_destination.reveal` | Refund destination viewed | مقصد بازپرداخت مشاهده شد |
| Sales | `reconciliation.resolve` | Payment case resolved | پرونده تطبیق پرداخت حل شد |
| Sales | `reconciliation.request_return_details` | Return details requested | اطلاعات بازگشت وجه درخواست شد |
| Sales | `wallet.adjust` | Wallet balance adjusted | موجودی کیف پول اصلاح شد |
| Merchandising | `discount.create` | Discount created | تخفیف ایجاد شد |
| Merchandising | `discount.update` | Discount updated | تخفیف ویرایش شد |
| Merchandising | `discount.enable` | Discount enabled | تخفیف فعال شد |
| Merchandising | `discount.disable` | Discount disabled | تخفیف غیرفعال شد |
| Merchandising | `discount.delete` | Discount deleted | تخفیف حذف شد |
| Merchandising | `review.verify` | Review verified | نظر تأیید شد |
| Merchandising | `review.reject` | Review rejected | نظر رد شد |
| Merchandising | `review.hide` | Review hidden | نظر پنهان شد |
| People | `user.create` | User created | کاربر ایجاد شد |
| People | `user.update` | User details updated | مشخصات کاربر ویرایش شد |
| People | `user.promote` | User promoted to admin | کاربر به مدیر ارتقا یافت |
| People | `user.roles` | User roles changed | نقش‌های کاربر تغییر کرد |
| People | `user.disable` | Account disabled | حساب کاربر غیرفعال شد |
| People | `user.enable` | Account re-enabled | حساب کاربر دوباره فعال شد |
| People | `user.demote` | Admin demoted | کاربر از مدیریت برداشته شد |
| People | `role.create` | Role created | نقش ایجاد شد |
| People | `role.update` | Role updated | نقش ویرایش شد |
| People | `role.delete` | Role deleted | نقش حذف شد |
| System | `shop_settings.update_delivery` | Delivery settings changed | تنظیمات ارسال تغییر کرد |
| System | `shop_settings.update_gift_wrap` | Gift-wrap settings changed | تنظیمات بسته‌بندی هدیه تغییر کرد |
| System | `shop_settings.update_tracking` | Tracking link settings changed | تنظیمات پیوند رهگیری تغییر کرد |
| System | `admin_notification_preference.update` | Notification settings changed | تنظیمات اعلان تغییر کرد |
| System | `telegram-binding.subscribe` | Telegram alerts connected | هشدارهای تلگرام متصل شد |
| System | `telegram-binding.rebind` | Telegram alerts reconnected | اتصال هشدارهای تلگرام دوباره برقرار شد |
| System | `telegram-binding.stop` | Telegram alerts stopped | هشدارهای تلگرام متوقف شد |
| System | `telegram-binding.invalidate` | Telegram alerts disconnected | اتصال هشدارهای تلگرام قطع شد |

Counts: Catalog 21, Sales 15, Merchandising 8, People 10, System 8 = 62. `catalog.import` is the per-commit summary event of a catalog import (counts only, no names or text; see `.specs/admin-catalog-import/spec.md`). Its attempts are recorded under the family key `catalog.import_attempt`, which is not a success key and so not in this registry.

**Unknown keys.** An event whose key is not in the registry is never hidden: its card shows the raw key in monospace as the label, the actor and the change count, with the group name **Other** («سایر») in the Details panel instead of a group. An event with an unknown key is returned only when no Action group filter is chosen.

**Shop content keys.** The Shop content effort (`.specs/admin-shop-content/spec.md`) adds four keys under **Merchandising**; they join the registry when that effort is built (the registry then holds 65 keys: Merchandising 12), and until the code writes them they are not stored:

| Group | Key | `en` label | `fa` label (drafted, unapproved) |
| --- | --- | --- | --- |
| Merchandising | `shop_about.update` | About page updated | صفحهٔ درباره ما ویرایش شد |
| Merchandising | `shop_contact.update` | Contact details updated | اطلاعات تماس ویرایش شد |
| Merchandising | `contact_message.mark_handled` | Contact message handled | پیام تماس رسیدگی‌شده ثبت شد |
| Merchandising | `contact_message.purge` | Contact message details removed | اطلاعات شخصی پیام‌های تماس حذف شد |

Their entities are `shop_about` (id `1`), `shop_contact` (id `1`) and `contact_message`; the purge is written by the system actor with counts only. Their safe summaries never contain text (see the Shop content spec); the Open link of a `contact_message.mark_handled` event goes to the Messages tab with `message=<id>`, and About and Contact events link to their tab. **Promotion keys.** Creating an all-products Promotion (`.specs/admin-promotions/spec.md`) adds `promotion.create` under Merchandising, so the registry holds 66 keys and Merchandising holds 13. The card label is "Promotion created" / "پیشنهاد ایجاد شد". It has no Open link. The other four Promotion keys join when edit, enable, disable and delete are built. **FAQ keys** (added 2026-11-03 with the Shop content FAQ tab, `.specs/admin-shop-content/spec.md`): four keys under **Merchandising**, entity `faq`, with no Open link. Their summaries never hold question or answer text.

| Group | Key | `en` label | `fa` label (drafted, unapproved) |
| --- | --- | --- | --- |
| Merchandising | `faq.create` | FAQ question added | پرسش متداول افزوده شد |
| Merchandising | `faq.update` | FAQ question updated | پرسش متداول ویرایش شد |
| Merchandising | `faq.delete` | FAQ question deleted | پرسش متداول حذف شد |
| Merchandising | `faq.reorder` | FAQ reordered | ترتیب پرسش‌های متداول تغییر کرد |

**Blog keys** (added 2026-12-19, `.specs/admin-blog/spec.md`): eight keys under **Merchandising**, entities `blog_category` and `blog_article`. Safe summaries carry only metadata (`nameEn`, `slug`, `previousSlug`, `locale`, `changedFields`, `wasPublishedLocales`) and NEVER store Article prose or rich-text JSON. Non-delete `blog_article.*` events carry an Open link to `/admin/blog/{id}` (gated by `manage-blog`); `blog_category.*` and `*.delete` events have no Open link.

| Group | Key | `en` label | `fa` label (drafted, unapproved) |
| --- | --- | --- | --- |
| Merchandising | `blog_category.create` | Blog category created | دسته‌بندی بلاگ ایجاد شد |
| Merchandising | `blog_category.update` | Blog category updated | دسته‌بندی بلاگ ویرایش شد |
| Merchandising | `blog_category.delete` | Blog category deleted | دسته‌بندی بلاگ حذف شد |
| Merchandising | `blog_article.create` | Blog article created | مقاله بلاگ ایجاد شد |
| Merchandising | `blog_article.update` | Blog article updated | مقاله بلاگ ویرایش شد |
| Merchandising | `blog_article.publish` | Blog article published | مقاله بلاگ منتشر شد |
| Merchandising | `blog_article.unpublish` | Blog article unpublished | انتشار مقاله بلاگ لغو شد |
| Merchandising | `blog_article.delete` | Blog article deleted | مقاله بلاگ حذف شد |

**Future keys.** Policy keys (`.specs/shop-content/spec.md`) are not named by any spec and not written by any code yet; the future effort that builds them adds its keys to the registry under **Merchandising** with `en` and `fa` labels; until then they show as Other.

**Registry test.** A unit test fails if any entry lacks a group among the five, or a non-empty label in `en.json` or `fa.json`; it also fails if the key set no longer contains the 62 keys above (the four Shop content keys are additional). The Action group filter is derived from the registry (a group selects its exact keys); no key list is duplicated elsewhere.

#### Scenario: Unknown key

- **GIVEN** an event with the action `policy_page.update`, which the registry does not know
- **WHEN** no Action group filter is chosen
- **THEN** its card shows `policy_page.update` in monospace, the actor and its change count, and its Details panel shows the group as "Other"

#### Scenario: Group filter and unknown keys

- **GIVEN** an event with the unknown key `policy_page.update` and one with `discount.update`
- **WHEN** the admin chooses Action group → Merchandising
- **THEN** only the `discount.update` event is listed

#### Scenario: Registry entry without a label

- **GIVEN** a registry entry whose `fa` label is empty
- **WHEN** the registry test runs
- **THEN** it fails and names the key

### Requirement: Event sentences

Fifteen actions have a hand-written sentence; every other action uses the fallback of the card. A sentence is an `en` and an `fa` vue-i18n message (one per variant) with named parameters, beside the registry labels. A small typed function next to the registry turns an event into the message variant and its parameters. Amounts use the existing Toman formatter (Persian digits and `تومان` in `fa`, Western digits and `Toman` in `en`). Adding a sentence for another key later is a registry change only.

| Action | Variants (`en` wording; `fa` drafted by the implementer) | Parameters |
| --- | --- | --- |
| `wallet.adjust` | credit: "{actor} credited {amount} to the wallet of {target}" · debit: "{actor} debited {amount} from the wallet of {target}" (variant by the sign of the recorded amount; `{amount}` is the absolute value) | `actor`, `target`, `amount` |
| `refund_destination.reveal` | "{actor} viewed the refund destination of {target}" | `actor`, `target` |
| `refund.wallet` | "{actor} refunded {amount} for {target} to the customer's wallet" | `actor`, `target`, `amount` |
| `refund.record_transfer` | "{actor} recorded a bank-transfer refund of {amount} for {target}" | `actor`, `target`, `amount` |
| `reconciliation.resolve` | `wallet_credit`: "{actor} resolved a payment case by crediting {amount} to the customer's wallet" · `manual_return`: "{actor} resolved a payment case by returning {amount} for {target}" · `no_funds_received`: "{actor} resolved a payment case for {target}: no money was received" | `actor`, `target`, `amount` |
| `order.ship` | with a recorded code: "{actor} marked {target} as shipped, tracking code {tracking}" · without: "{actor} marked {target} as shipped" | `actor`, `target`, `tracking` |
| `order.update_tracking` | set (no previous code): "{actor} set the tracking code of {target} to {tracking}" · changed: "{actor} changed the tracking code of {target} from {from} to {tracking}" · cleared: "{actor} removed the tracking code of {target}" | `actor`, `target`, `tracking`, `from` |
| `shop_settings.update_delivery` | fee only: "{actor} changed the delivery fee from {from} to {to}" · threshold only: "{actor} changed the free-delivery threshold from {from} to {to}" · both: "{actor} changed the delivery fee from {from} to {to} and the free-delivery threshold from {thresholdFrom} to {thresholdTo}" | `actor`, `from`, `to`, `thresholdFrom`, `thresholdTo` |
| `shop_settings.update_gift_wrap` | changed: "{actor} changed the gift-wrap fee from {from} to {to}" · turned on (no previous fee): "{actor} turned on gift wrapping at {to}" · turned off: "{actor} turned off gift wrapping (the fee was {from})" | `actor`, `from`, `to` |
| `shop_settings.update_tracking` | set: "{actor} set the Iran Post tracking link" · changed: "{actor} changed the Iran Post tracking link" · cleared: "{actor} removed the Iran Post tracking link" | `actor` |
| `user.disable` | "{actor} disabled the account of {target}" | `actor`, `target` |
| `user.enable` | "{actor} re-enabled the account of {target}" | `actor`, `target` |
| `user.promote` | "{actor} promoted {target} to admin" | `actor`, `target` |
| `user.demote` | "{actor} removed admin access from {target}" | `actor`, `target` |
| `role.update` | "{actor} edited {target}: {added} permissions added, {removed} removed" (vue-i18n plural forms) | `actor`, `target`, `added`, `removed` |

**Parameter rules.**

- `{actor}` follows the card's actor rule (name, else phone, else System). `{target}` is a noun phrase built from the batched lookup: a user by name; an order as "order 10492" («سفارش ۱۰۴۹۲»); a role as "the role Support agent". When the target cannot be named (not found, a user with no name, or no reference in the event) it is the plain noun: "a user", "an order", "a role". `reconciliation.resolve` without an order reads "a wallet top-up" for `no_funds_received`.
- A target user appears **by name only, never by phone**. Only the actor falls back to a phone number.
- `{amount}`, `{from}`, `{to}`, `{thresholdFrom}`, `{thresholdTo}` are Toman amounts with the unit. An absent previous value (first configuration of the delivery fee or threshold) reads "not set" («تنظیم‌نشده»).
- The variant and every parameter come only from the **allow-list** below. A sentence never prints free text an admin typed: not a reconciliation evidence reference, mismatch reason or bank transfer reference, not a wallet reason, not a tracking URL prefix. The reason of an event shows only in quotes in the card footer. Redacted data is never in a sentence because it is never in a summary.

| Action | Summary fields the sentence may read | Target reference |
| --- | --- | --- |
| `wallet.adjust` | `amountToman` | user: `userId` |
| `refund_destination.reveal` | none | order: `orderId` if present |
| `refund.wallet`, `refund.record_transfer` | `amountToman` | order: the entity id |
| `reconciliation.resolve` | `resolution`, `confirmedAmountToman` | order: `orderId` if present |
| `order.ship` | `trackingCode` | order: the entity id |
| `order.update_tracking` | `old`, `new` | order: the entity id |
| `shop_settings.update_delivery` / `_gift_wrap` | `old`/`new` of `deliveryFeeToman`, `freeDeliveryThresholdToman` / `giftWrapFeeToman` | none |
| `shop_settings.update_tracking` | whether `old`/`new` of `trackingUrlPrefix` is null (the URL itself is not printed) | none |
| `user.disable`, `.enable`, `.promote`, `.demote` | none | user: the entity id |
| `role.update` | the lengths of `added` and `removed` | role: the entity id |

**Naming targets.** Names are looked up when the list loads: for the rows on the page, one batched query per entity type (users, roles, orders by order number, perfumes), at most four lookup queries however many rows there are. Nothing new is stored. The list response carries a `targets` map (see API contract) and each item carries its target reference; the client builds `{target}` from them.

**Sentence test.** A unit test fails if any of the 15 actions lacks a message in `en.json` or `fa.json` for any of its variants, or if a message uses a parameter the typed function does not supply for that variant.

#### Scenario: Delivery fee changed

- **GIVEN** a `shop_settings.update_delivery` event by Sara Ahmadi whose summary changes `deliveryFeeToman` from 50000 to 60000
- **WHEN** the page renders in `en`, then in `fa`
- **THEN** the card reads "Sara Ahmadi changed the delivery fee from 50,000 Toman to 60,000 Toman" and, in `fa`, the Persian equivalent with Persian digits and `تومان`

#### Scenario: Wallet debit

- **GIVEN** a `wallet.adjust` event with `amountToman` -150000 for user Maryam Hosseini, reason "Duplicate credit"
- **WHEN** it is listed
- **THEN** the sentence is "… debited 150,000 Toman from the wallet of Maryam Hosseini", the footer shows “Duplicate credit”, and neither the sentence nor the list response contains the user's phone number or the balances

#### Scenario: Reason never printed in a sentence

- **GIVEN** a `reconciliation.resolve` event whose summary has an `evidenceReference` and an `amountMismatchReason`
- **WHEN** it is listed
- **THEN** the card sentence contains neither text, and the list response for that item contains neither (they appear only in the Details panel)

#### Scenario: Target not found

- **GIVEN** a `role.update` event for a role that was deleted afterwards
- **WHEN** it is listed
- **THEN** the sentence reads "… edited a role: …" and no Open link is shown

#### Scenario: Batched lookups

- **GIVEN** a page of 20 events that reference 12 distinct users, 5 orders and 3 roles
- **WHEN** the list loads
- **THEN** the server runs one lookup query for users, one for orders and one for roles, and none for perfumes

### Requirement: Details panel

The whole card is the click target of an animated **Details panel**; the Details button stays for keyboard users with `aria-expanded` and `aria-controls`. Clicking on the "Open …" link or anywhere inside the open panel does not toggle it, so text can be selected and copied. Several cards can be open at once. The state is not in the URL.

- **Animation:** height and opacity over about 300 ms; with `prefers-reduced-motion: reduce` the panel changes without animation. The chevron rotates when open and points toward the inline end when closed, so it flips in RTL. A closed panel is `inert`, so its content is not reachable by keyboard or screen reader.
- **Fetch:** the first time a card opens, the page calls `GET /api/v1/admin/audit-log/{id}`; the answer is cached for the page (events are immutable). While it loads the panel shows three skeleton lines; on failure it shows a short error with a Retry button inside the panel, and the rest of the page is unaffected.
- **Content, in order:**
  1. **Change rows**: up to five at first, as "Field: before → after" or "Field: value" lines.
  2. When the event has more than five rows, a **"Show all N changes"** button; it reveals the remaining rows in place, without a request, and the panel scrolls (about 20 rows tall) past that. Closing the card resets it to five rows. With five rows or fewer there is no button. With zero rows the panel says "No recorded changes."
  3. The **raw action key** (monospace), the **group** (or "Other"), `entityType/entityId` (monospace, "—" when the id is null), and the **request ID** ("No request ID" when absent). The reason is not repeated here.
  4. An **"Open <entity>"** link when the entity has a page for this admin (below).
- **Open link:** shown only when the entity has a per-record admin page, the viewer holds that page's nav permission, and, for users, roles, orders and perfumes, the batched lookup found the record. Never for a deleted record (`*.delete` actions) or an entity that never had a page.

| Event | Open link |
| --- | --- |
| `product.*` (entity `perfume`) | `/admin/products/{id}` |
| `order.*`, `refund.*` (entity `order`) | `/admin/orders/{id}` |
| `cancellation_request.*`, `refund_destination.reveal` | the order named by `summary.orderId` (`/admin/orders/{orderId}`) |
| `reconciliation.*` | `/admin/payment-reconciliation?case={id}` |
| `wallet.adjust` | `/admin/wallets/{summary.userId}` (the wallet page takes the user id; the event's entity id is the wallet-account id) |
| `user.*` | `/admin/users/{id}` |
| `role.create`, `role.update` | `/admin/roles/{id}` |
| `review.*` | `/admin/reviews?review={id}` |
| `shop_settings.*` | `/admin/shop-settings` |
| `bottle-size.prices` | `/admin/bottle-sizes/{id}/prices` |
| `blog_article.create`, `blog_article.update`, `blog_article.publish`, `blog_article.unpublish` | `/admin/blog/{id}` |
| brand, scent-note, occasion, other bottle-size keys, `discount.*`, `promotion.create`, `blog_category.*`, `telegram-binding.*`, `admin_notification_preference.update`, every `*.delete`, unknown keys | none (list-only pages, deleted records or no page) |

English links use the `/en` prefix.

**Change rows from a change summary.** One shared function turns the summary into rows; the list's `changeCount` and the panel use the same function, so "N changes" always equals the number of rows. It collapses the four shapes the application writes today:

- `{ field: { from, to } }` → one before → after row per field;
- sibling `old` and `new` objects → one before → after row per key;
- a map of `{ from, to }` objects (`prices`, `changes`) → one row per entry, labelled "Field · key" with the key as stored;
- `added` / `removed` arrays → one row per entry ("Added: …", "Removed: …");
- other arrays → one row joining the items; other scalars → one value row; any other nested object → one row of compact JSON; `null`, `undefined` or `{}` → zero rows.

Field names come from a small `i18n` map for known keys (delivery fee, free-delivery threshold, gift-wrap fee, tracking URL prefix, amount, balance before, balance after, user, ledger entry, order, tracking code, size) and otherwise from the humanised key ("sections" → "Sections"). Numbers use the locale's digits; a field whose name ends in `Toman` is shown as an amount with the unit; `null` shows "—"; booleans show Yes/No («بله»/«خیر»).

#### Scenario: Open and close a card

- **WHEN** the admin clicks anywhere on a card that is closed, then clicks its text inside the open panel, then clicks the card header again
- **THEN** the panel opens with one detail request, the second click selects text without closing it, and the third click closes it; the button's `aria-expanded` follows

#### Scenario: Reduced motion

- **GIVEN** the user prefers reduced motion
- **WHEN** a card opens
- **THEN** the panel appears without a height or opacity transition

#### Scenario: Fourteen price changes

- **GIVEN** a `bottle-size.prices` event with 14 changed perfumes
- **WHEN** the admin opens it
- **THEN** five rows and a "Show all 14 changes" button show; the button reveals the other nine rows in place with no extra request, and the fallback card reads "Bottle size prices changed · … · 14 changes"

#### Scenario: Entity without a page

- **GIVEN** a `brand.delete` event
- **WHEN** its panel is open
- **THEN** it shows the key, `brand/<id>` and the request ID, and no Open link

#### Scenario: Link needs the page permission

- **GIVEN** an admin who holds `view-audit-log` but not `view-orders`
- **WHEN** they open an `order.ship` event
- **THEN** the panel shows no "Open order" link

#### Scenario: Detail request fails

- **GIVEN** `GET /api/v1/admin/audit-log/{id}` fails
- **WHEN** a card opens
- **THEN** the panel shows an error with Retry, and other cards, the filters and the pager still work

### Requirement: Filters

A toolbar above the feed holds, in this order, and wraps onto several lines on a phone:

- **Search** (`q`, `AdminSearchInput`, debounced 300 ms): matches an **exact entity ID** or an **exact request ID** (case-sensitive, trimmed, at most 100 characters). It does not search names, order numbers, phone numbers or free text.
- **Action group** select: "All groups" (default), Catalog, Sales, Merchandising, People, System (`group=catalog|sales|merchandising|people|system`).
- **Actor** select: "All actors" (default), every admin who has at least one event (by name, else phone), and "System" (events with no actor). Options come from `GET /api/v1/admin/audit-log/actors` (`actor=<userId>` or `actor=system`).
- **From** and **To** days (`AdminDayInput`, the Orders list's day control): `Asia/Tehran` days, Jalali in `fa`; URL values are Gregorian `YYYY-MM-DD`. From is inclusive from 00:00 and To inclusive to 24:00 of that Tehran day. A To earlier than From gives the filtered-empty state, not an error.
- **Clear filters**, visible while any filter, the search or the entity chip is active.

All filters combine with AND. Exact action, entity type and outcome filters are not in v1 (Later).

**Entity chip.** The page also accepts `entityType` and `entityId` together. They show as a removable chip above the feed ("History of order 10492" («تاریخچه سفارش ۱۰۴۹۲»); for a record that cannot be named, "History of `entityType/entityId`" in monospace) and restrict the feed to that entity. Removing the chip drops both parameters. Either parameter alone is ignored. No other page links to this in v1.

**URL state.** All page state is in the query string: `q`, `group`, `actor`, `from`, `to`, `entityType`, `entityId`, `cursor`, written with `replace`. Any filter change removes `cursor`. The client drops invalid values (unknown `group`; `actor` that is neither a UUID nor `system`; a malformed day; an `entityType` that is not 1–64 characters of `a-z`, `0-9`, `_`, `-`; an `entityId` over 128 characters). Reloading or sharing the URL reproduces the same filters.

#### Scenario: Filter by group and actor

- **GIVEN** events by Sara in Catalog and Sales, and by Reza in Sales
- **WHEN** the admin chooses Sales and then Sara
- **THEN** only Sara's Sales events are listed and the URL reads `?group=sales&actor=<Sara's id>`

#### Scenario: System actor filter

- **WHEN** the admin chooses Actor → System
- **THEN** only events with no actor are listed and the URL reads `?actor=system`

#### Scenario: Day range in Tehran time

- **GIVEN** an event at 21:00 UTC on 24 October (00:30 on 25 October in Tehran)
- **WHEN** the admin sets From and To both to 25 October
- **THEN** that event is listed, and an event at 20:00 UTC on 24 October is not

#### Scenario: Search by request ID

- **GIVEN** two events sharing the request ID `req_51d7b0aa`
- **WHEN** the admin types that ID
- **THEN** exactly those two events are listed, and a partial ID `req_51d7` lists none

#### Scenario: Deep link with an entity chip

- **WHEN** the admin opens `/admin/audit-log?entityType=order&entityId=<id>`
- **THEN** the chip "History of order 10492" shows, only that order's events are listed, and removing the chip lists all events again

#### Scenario: Invalid URL values

- **WHEN** the admin opens `?group=bogus&from=2026-13-40&entityType=order`
- **THEN** all three are dropped, the unfiltered newest events are listed and the URL is cleaned

### Requirement: Cursor paging

The feed shows **20 cards per page**, ordered by creation time then `id`, both descending, with explicit **Previous** and **Next** buttons under it. There is no page-size selector, no page numbers, no total count and no infinite scroll. Page-number paging stays for the other admin lists.

- The cursor is an opaque string carrying a direction and the position `(created_at, id)` of a boundary event. The timestamp is carried at the database's full (microsecond) precision, not as a JavaScript millisecond date.
- **Next** shows the next 20 older events after the last card; **Previous** shows the 20 newer events before the first card. Events sharing the same `created_at` (a bulk resolve, a disable that invalidates a binding) are neither skipped nor repeated across pages.
- The response carries `nextCursor` and `previousCursor`, each `null` when there is nothing further in that direction (Previous is disabled on the newest page, Next on the last). The server fetches 21 rows to know whether another page exists.
- Events written while the admin is browsing appear on the newest page after a reload; Next and Previous keep their position by key, so nothing is shown twice.
- **A cursor that cannot be used** (malformed, tampered with, or yielding an empty page for a present cursor) restarts at the newest events: the server treats an undecodable cursor as absent, and the client drops a cursor whose page comes back empty and shows the newest page.
- Changing page scrolls the feed to its top and moves focus to the feed heading. While a page is loading, Previous and Next are disabled.

#### Scenario: 45 events, page through

- **GIVEN** 45 events
- **WHEN** the admin pages with Next, then with Previous
- **THEN** the pages hold 20, 20 and 5 events in newest-first order, Previous is disabled on the first page and Next on the third, and going back shows the same events as before

#### Scenario: Identical timestamps

- **GIVEN** 30 events with the same `created_at`
- **WHEN** the admin pages through them
- **THEN** each event appears exactly once, in `id` descending order

#### Scenario: Sub-millisecond neighbours

- **GIVEN** two events 300 microseconds apart whose boundary falls between two pages
- **WHEN** the admin pages across the boundary
- **THEN** neither is skipped nor repeated

#### Scenario: Stale cursor

- **WHEN** the admin opens a URL with `?cursor=garbage`
- **THEN** the newest 20 events are listed and the cursor is removed from the URL

#### Scenario: Filters reset the cursor

- **GIVEN** the admin is on the second page
- **WHEN** they change the Action group
- **THEN** `cursor` is removed and the newest matching events show

### Requirement: States

- **Loading:** five skeleton cards (a sentence line and a footer line each) in the feed while the list is loading, including after a filter or page change; `aria-busy` on the feed. The toolbar stays usable.
- **Empty (no filter, search or chip active):** "No audit events yet." with no illustration or checklist.
- **Filtered empty:** "No events match these filters." with a **Clear filters** button that clears the search, filters, chip and cursor.
- **Error:** an inline alert with Retry in place of the feed (a 401 uses the shell's session-ended dialog, a 403 the shell's forbidden alert).
- **Phone and direction:** filters wrap; the column keeps a 16px gutter, no horizontal scroll at 390 px; the layout mirrors in RTL: timeline edge, dots, chevron and pager order use logical sides (`ps-`, `border-s`, `rtl:rotate-180`), the time sits at the end of the footer in both directions.

#### Scenario: Empty log

- **GIVEN** no audit events
- **WHEN** an admin opens the page
- **THEN** it shows "No audit events yet." and no Clear filters button

#### Scenario: Filters with no match

- **GIVEN** events exist but none by the chosen actor in the chosen range
- **WHEN** the filters are applied
- **THEN** the page shows "No events match these filters." and Clear filters restores the full feed

#### Scenario: Server error

- **GIVEN** the list endpoint answers 500
- **WHEN** the page loads
- **THEN** an alert with Retry replaces the feed; Retry refetches

### Requirement: Reads are private and not audited

`GET /api/v1/admin/audit-log`, `GET /api/v1/admin/audit-log/{id}` and `GET /api/v1/admin/audit-log/actors` send `cache-control: private, no-store`, call `requirePermission(event, "view-audit-log")` first and validate their query or path with Zod (`400 validation_failed`). Viewing the audit log, a single event or the actor list writes **no** audit event: the audit-log spec designates only full refund-destination reads as sensitive, and a read-audited log would grow with every view. The Details panel never reveals more than the recorded summary, which is already redacted at write time; no endpoint returns a full refund destination, OTP, token or card data.

#### Scenario: Viewing leaves no trace

- **GIVEN** the audit table holds N rows
- **WHEN** an admin loads the page, filters, pages and opens three Details panels
- **THEN** the table still holds N rows

#### Scenario: Caching headers

- **WHEN** any of the three endpoints answers
- **THEN** the response has `cache-control: private, no-store`

#### Scenario: Unknown event id

- **WHEN** `GET /api/v1/admin/audit-log/{id}` is called with a well-formed UUID that does not exist
- **THEN** it answers `404 not_found`; a malformed id answers `400 validation_failed`

## API contract

All handlers live under `server/api/v1/admin/audit-log/`, are `private, no-store`, require `view-audit-log`, and read through a repository (`admin-audit.repository.ts`) and a service; route handlers only validate, authorise and translate.

| Endpoint | Permission | Purpose |
| --- | --- | --- |
| `GET /api/v1/admin/audit-log?q=&group=&actor=&from=&to=&entityType=&entityId=&cursor=` | `view-audit-log` | One page of 20 events, newest first, with the batched target names |
| `GET /api/v1/admin/audit-log/{id}` | `view-audit-log` | One event in full, fetched when its card opens |
| `GET /api/v1/admin/audit-log/actors` | `view-audit-log` | Options for the Actor select (the small read-only options endpoint) |

**List query.** All parameters optional. `q`: 1–100 characters after trimming. `group`: one of `catalog|sales|merchandising|people|system` (resolved to the registry's exact keys). `actor`: a user UUID or `system`. `from`, `to`: `YYYY-MM-DD` Tehran days. `entityType` and `entityId` together. `cursor`: opaque. Anything invalid answers `400 validation_failed` (the client sanitises first, so a normal user never sees it).

**List response** `{ items, targets, nextCursor, previousCursor }`. Item (a bounded projection, never the raw summary):

```
{ id, createdAt (ISO UTC), action, outcome, reason | null,
  actor: { id, givenName, familyName, phoneE164 } | null,
  entityType, entityId | null,
  changeCount,
  facts,          // the allow-listed summary fields for this action only (Event sentences)
  target: { type: "user" | "role" | "order" | "perfume", id } | null }
```

`targets` is `{ user: { [id]: name }, role: { [id]: name }, order: { [id]: orderNumber }, perfume: { [id]: { en, fa } } }`, containing only ids found for rows on this page and for the `entityType`/`entityId` chip when its type is one of the four. A missing id is "not found". The service reads `change_summary` for the 20 rows only to compute `changeCount` and `facts`.

**Detail response** `{ id, createdAt, action, outcome, reason | null, actor | null, entityType, entityId | null, correlationId | null, summary | null }`; `summary` is the stored jsonb. Rows are produced client-side by the shared function.

**Actors response** `{ items: [{ id, givenName, familyName, phoneE164 }] }`: the distinct non-null actors of all events, ordered by name; the "System" option is added by the client and is always offered.

**Errors:** `401 unauthenticated`, `403 forbidden`, `400 validation_failed`, `404 not_found` (detail only).

## Data and code notes

- **No migration.** The table has indexes on `(created_at desc)`, `(entity_type, entity_id, created_at desc)` and `(actor_user_id, created_at desc)`; none on `action`, `outcome` or `correlation_id`. At this shop's volume the group filter and the request-ID search are acceptable without one. Any later index is a reviewed migration (ADR-0007), never added by hand.
- The shared pieces (`shared/`): the registry, the target-reference function, the facts allow-list, the change-row function and the Open-link function; both server (for `changeCount`, `facts`, `target`) and client use them, so the page cannot show a count that differs from its rows.
- Client: Vue Query composables `useAdminAuditLog`, `useAdminAuditEvent`, `useAdminAuditActors`; filter and cursor state live in the URL. Components under `app/components/admin/` built from `components/ui/` primitives (Badge, Button, Select, Skeleton, Alert) plus the existing `AdminPageHeader`, `AdminSearchInput` and `AdminDayInput`; the page `app/pages/admin/audit-log.vue` replaces the placeholder and keeps `definePageMeta({ permission: "view-audit-log" })`. i18n under `admin.auditLog.*`; the Persian wording is drafted and added to `i18n/unapproved.md`.
- Cursor columns: `created_at` is compared at full precision (the cursor stores the database text value).
- The legacy shapes of existing events (the four old/new conventions, `{}` summaries on no-op saves of brand/scent-note/occasion updates, `wallet.adjust` keyed by the wallet-account id, three shapes of `telegram-binding.invalidate`) are read as they are; nothing is rewritten.

## Out of scope

Editing, deleting or redacting events; changing retention; recording `denied` and `failed` events (Open items); CSV or any other **export** of the audit log (the specs allow exports only for refund destinations); a "view as" or impersonation feature; auditing reads of the log; a per-event permission model (`view-audit-log` is all-or-nothing); realtime updates of the feed; shopper activity (it lives in the order's own history).

## Later / not in v1

Promoted to v1 only when the owner says so.

- **Outcome filter** (success / denied / failed), once denied and failed events are recorded.
- **Exact action filter** and **entity type filter** (v1 filters by group only; the URL already carries `entityType`/`entityId` as a pair).
- **Sensitive actions** quick filter (money, refund-destination reads, access changes).
- **"View history" links** on Orders, Users, Products and Shop settings (per-card) into this page with `entityType`/`entityId` or `shop_settings.*`. Wallet events are keyed by the wallet-account id, so a wallet link needs a user-id aware filter first.
- **CSV export**: explicitly not planned.
- Searching by order number, user name or phone (v1 `q` matches stored IDs only), names for the per-entry keys of price maps, and sentences for more actions (a registry change only).

## Verification and acceptance

- **Unit:** the registry test (group and both labels for every entry; the 62 keys present); the sentence test (15 actions, every variant in both locales, no unsupplied parameter); the facts allow-list (no field outside it reaches the list item; free-text fields such as `evidenceReference`, `amountMismatchReason`, `reference`, the wallet reason and `trackingUrlPrefix` never do); the change-row function over each of the four stored shapes, zero-row inputs and the 14-entry price map, with `changeCount` equal to the row count; the target-reference and Open-link functions per action; query and cursor schemas; URL sanitising; `fa`/`en` Toman, digit and Jalali formatting.
- **Server (integration, PostgreSQL):** each endpoint for success, validation and permission (guest 401, admin without `view-audit-log` 403, holder 200) and `cache-control: private, no-store`; each filter and their combination, including Tehran day boundaries and `system`; exact-ID and request-ID search; cursor paging over 45 rows, 30 identical timestamps and sub-millisecond neighbours (no gaps, no repeats), `previousCursor`/`nextCursor` at both ends, a malformed cursor; target lookups run at most once per entity type for a 20-row page and not at all for a page without references; a deleted role or missing user is unresolved; unknown actions listed and excluded by group; a fixture `denied` and `failed` row is returned with its outcome; reading writes no `admin_audit_events` row; the detail 404 and 400.
- **Component/E2E (Playwright, axe, `fa` RTL and `en` LTR, light and dark, 1440 and 390 px):** day grouping; sentence and fallback cards; non-success badge; open/close by click and by keyboard, selection inside the panel, reduced motion, "Show all N changes", Open link with and without the page permission, no link for a deleted record; every filter and the chip with URL round-trip and reload; Previous/Next and their disabled ends; loading, empty, filtered-empty and error states; a detail request failure.
- **Guard test:** every handler under `server/api/v1/admin/audit-log/` calls `requirePermission(`.
- Persian strings are drafted and unapproved; no visual claim is verified until the page runs.

## Constitution check

- **I. Minimal first:** one feed, three reads, no migration, no export, no new permission.
- **VI. Accessible, surface-aware UI:** default shadcn admin surface, stock primitives, labelled controls, logical sides for RTL, reduced-motion respected, outcome never conveyed by colour alone.
- **VII. Security:** server-side permission on every read, private uncached responses, Zod at the boundary, redacted-by-construction summaries, allow-listed sentence fields, no secrets or destinations on the page, append-only table untouched, text rendered as text.
- **IX. Data models before implementation:** no schema change; read paths stated with their indexes and the cursor's precision.
- **XI. Same-origin API and Vue Query:** reads through `useAdmin*` composables on `/api/v1/admin/audit-log*`; filter state in the URL, not mirrored into Pinia.

## Assumptions (owner may change)

- No new database index is needed at this shop's volume (confirmed in the map); revisit when the group filter or request-ID search is slow.
- The list endpoint's `previousCursor` is computed with one extra existence query; the exact cursor encoding is an implementation choice as long as the scenarios hold.
- The Actor options endpoint is a third read beside the two named in the map (list and detail); it has the same access and caching rules.
- The wording of all sentences, labels, empty states and the field-name map is drafted and unapproved; the `fa` strings are drafted by the implementer and listed in `i18n/unapproved.md`.
- A To day earlier than From shows the filtered-empty state rather than an error.
- Tracking-link sentences do not print the URL (up to 500 characters); the old and new prefix are in the Details panel.
- Focus moves to the feed heading after a page change (accessibility completion, not a confirmed decision).

## Open items and hand-offs

- **Recording `denied` and `failed` events** (`.specs/audit-log/spec.md`, "Failed attempts are recorded safely"): implemented; the page shows them with the red dot and the outcome badge. Its outcome filter is still a Later item.
- **Shop content keys:** the four About, Contact and contact-message keys above join the registry when the Shop content effort is built (`.specs/admin-shop-content/spec.md`); the FAQ keys joined with the FAQ tab (2026-11-03); the policy keys are added by the later effort that builds those pages.
- Owner copy approval for the new `admin.auditLog.*` strings.
