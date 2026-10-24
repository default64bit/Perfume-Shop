# admin-shop-settings

## Scope

Phase: **v1**. This feature is included in the first release.

Covers the admin **Shop settings** destination (`/admin/shop-settings`, `/en/admin/shop-settings`; nav key `shop-settings`, page permission `view-shop-settings`) limited to the four checkout settings: delivery fee, free-delivery threshold, gift-wrap fee and the Iran Post tracking URL prefix. The rules for those values are owned by `.specs/shop-settings/spec.md`; contact, social and content settings stay with `.specs/shop-content/spec.md` and are not on this page.

Source decisions: wayfinder map GitHub #213, ticket Shop settings: the four checkout settings (#216). Decision record: `.specs/decision-log.md` ("Checkout and Orders").

## Purpose

Let the shop open checkout once and keep its delivery, gift-wrap and tracking settings correct, with every change visible to the next checkout quote and to the audit trail.

## Requirements

### Requirement: Page and cards

The page renders, on the default shadcn admin surface, an `AdminPageHeader` "Shop settings" and three cards, each with its own status badge and **Save**:

- **Delivery** (fee and free-delivery threshold): "Configured" or "Not configured: checkout is closed".
- **Gift wrap** (fee): "On" or "Off".
- **Order tracking** (Iran Post URL prefix): "Configured" or "Not configured: codes show without a link". A live preview shows the link for an example code, such as `https://tracking.post.ir/q=ABC123`.

While delivery is unconfigured, a warning alert at the top of this page and of the admin Orders page reads "Checkout is closed until the delivery fee and free-delivery threshold are set", linking here. Amounts use the same thousands-separated, locale-digit input as the wallet adjustment. Each card shows the last editor's name and time.

### Requirement: Permissions

`view-shop-settings` opens the page and reads all four values; `manage-delivery-settings` edits **Delivery and Order tracking**; `manage-gift-wrap-settings` edits **Gift wrap**. A card the admin cannot edit is read-only with no Save. No new permission key.

### Requirement: Saving, clearing and validation

- Fee and threshold are saved together and both are required. Once configured, delivery can be changed but **never cleared** (no "close the shop" switch in v1).
- Gift wrap is **turned off** by clearing its fee, after a confirm.
- Tracking can be cleared freely. It stays a **prefix**: link = prefix + URL-encoded code (no `{code}` placeholder); an absolute `http`/`https` URL, at most 500 characters, no whitespace, no network check.
- Whole Toman, cap 100,000,000; delivery fee ≥ 0, threshold ≥ 1, gift-wrap fee ≥ 1.

### Requirement: Revision and quote invalidation

`shop_settings.revision` goes up by 1 only when the delivery fee, threshold or gift-wrap fee actually changes value. A save with the same values, or a tracking-only change, does not bump it. Every unconsumed checkout quote issued against an older revision becomes stale (`.specs/checkout/spec.md`).

### Requirement: Concurrency and audit

Each save sends the `expectedUpdatedAt` it loaded; a changed row answers `409 stale_settings` with the current values, and the card shows "Someone else changed these settings" and reloads. Audit `shop_settings.update_delivery`, `shop_settings.update_gift_wrap`, `shop_settings.update_tracking`, each with the old and new values of the changed fields and the revision; a save that changes nothing writes no audit entry.

#### Scenario: Two admins save delivery

- **GIVEN** two admins opened the page at the same time
- **WHEN** both change the fee and the second saves after the first
- **THEN** the second save answers `409 stale_settings`, the card reloads with the first admin's value, and only one audit entry exists

## API contract

| Endpoint | Permission | Purpose |
| --- | --- | --- |
| `GET /api/v1/admin/shop-settings` | `view-shop-settings` | The four values, `revision`, `updatedAt`, last editor's name |
| `PUT /api/v1/admin/shop-settings/delivery` | `manage-delivery-settings` | `{ deliveryFeeToman, freeDeliveryThresholdToman, expectedUpdatedAt }` |
| `PUT /api/v1/admin/shop-settings/gift-wrap` | `manage-gift-wrap-settings` | `{ giftWrapFeeToman: number \| null, expectedUpdatedAt }` |
| `PUT /api/v1/admin/shop-settings/tracking` | `manage-delivery-settings` | `{ trackingUrlPrefix: string \| null, expectedUpdatedAt }` |
| `GET /api/v1/admin/shop-settings/status` | `view-orders` or `view-shop-settings` | `{ deliveryConfigured }`, so the Orders page can show the checkout-closed warning without exposing the amounts |

All `private, no-store`, Zod-validated; errors carry `fieldErrors`. The four settings share one row version (`updatedAt`): a save on any card makes every other open card stale, which reloads with the same `409 stale_settings` rule. A last editor without a name is shown by phone number. The warning links to Shop settings only for an admin holding `view-shop-settings`. The storefront reads the non-secret amounts through `GET /api/v1/public/checkout-settings` (`.specs/checkout/spec.md`).

## Out of scope

Contact, social and content settings; a "close the shop" switch; a setup-checklist entry (the deferred Dashboard may add one).

## Verification and acceptance

`.specs/orders-effort/plan.md`, matrix rows S1–S6.

## Assumptions and open items

Copy is draft and unapproved; the last editor's name comes from `updated_by`.
