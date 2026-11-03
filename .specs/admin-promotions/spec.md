# Admin promotions

## Scope

Phase: **v1**. This feature is included in the first release.

The Promotions tab on the admin Discounts page, its API, the audit events, and the image purpose. Shopper behaviour is specified in `.specs/promotions/spec.md`. Decisions: GitHub issue #305 and the Promotions wayfinder map (#295).

## Purpose

An admin with `manage-discounts` schedules a Promotion and can see, from the list and the audit log, what it does and who changed it.

## Terms

Use `CONTEXT.md`: **Promotion**, **Promoted price**, **List price**. Status is derived, never stored: disabled, then scheduled (now before start), then ended (now at or after end), otherwise active.

## Requirements

### Requirement: Promotions tab

The Discounts page has a Promotions tab beside codes. The tab control sits on the same row as the Discounts title. New promotion sits in the page header, in the same place as New code, and in the empty state when the list has no rows. The list uses the shared admin table: muted header, "showing from–to of total" footer, Previous/Next, 20 rows. Columns are title, percentage, target summary, window, and derived status. Search and a status filter work like the discount-code list and are kept in the URL. Search matches either title. The overflow menu offers Edit, Enable or Disable, and Delete only when no order line references the Promotion. Empty, no-results, and load-error states match the discount-code table. *(2026-11-03)* The toolbar ends with the Table | Cards switch of `admin-shell` "Table and card views", shared with the Codes tab; in the card view each Promotion is a tile card with its image filling the top area behind the percentage (the section tint when it has none), its title, status, target, window and the same overflow menu. The list rows therefore carry the image (see the API contract).

#### Scenario: Used promotion

- **GIVEN** an order line references a Promotion
- **WHEN** an admin opens its menu
- **THEN** Delete is absent and Disable is offered

### Requirement: Create and edit dialog

One dialog creates and edits. Fields are paired: Persian and English titles, Persian and English subtitles, percentage (with a % addon) beside Enabled, start beside end using the existing Tehran date-and-time control, and the two display switches side by side. Titles are 1 to 60 characters in both languages. Subtitles are both filled or both empty, each up to 120. Percentage is an integer from 1 to 99. Start and end are required and start is before end. The image control is the shared admin image field: JPEG, PNG, or WebP, up to 10 MB, both alt texts required when an image is set, no extra crop. The media purpose is `promotion` and uses `manage-discounts`.

One target kind: all products (no values), specific perfumes, brand, note, or occasion (1 to 50 values), or gender or temperature (exactly one). Gender labels are Women (includes unisex), Men (includes unisex), and Unisex only. The perfume picker lists published and archived perfumes, tags archived ones, and hides drafts. A live count of matching published perfumes warns when it is zero. The count is computed on read. The form asks for it 300 ms after the target changes.

Saving sends the expected update timestamp. A mismatch is `409 stale_version`. The success toast says shoppers will see the change within about a minute.

#### Scenario: Half a subtitle

- **GIVEN** the Persian subtitle is filled and the English subtitle is empty
- **WHEN** the admin saves
- **THEN** the dialog rejects the save and does not change the Promotion

#### Scenario: Stale edit

- **GIVEN** another admin saved the Promotion after this dialog opened
- **WHEN** this admin saves
- **THEN** the response is `409 stale_version` and the first admin's edit remains

### Requirement: Enable, disable, and delete

Enable and disable need the expected update timestamp. Delete is offered only when no order line references the Promotion, and otherwise returns `409 in_use`. A database restriction is the backstop if a line is written in the race. Deleting a brand, note, or occasion that a Promotion still targets is refused, and that entity's in-use count includes Promotions.

### Requirement: Audit

Each mutation writes one Merchandising audit event in the same transaction. The card uses the registry label and has no hand-written sentence and no Open link.

| Key | English | Persian |
| --- | --- | --- |
| `promotion.create` | Promotion created | پیشنهاد ایجاد شد |
| `promotion.update` | Promotion updated | پیشنهاد ویرایش شد |
| `promotion.enable` | Promotion enabled | پیشنهاد فعال شد |
| `promotion.disable` | Promotion disabled | پیشنهاد غیرفعال شد |
| `promotion.delete` | Promotion deleted | پیشنهاد حذف شد |

Create records the saved fields, whether an image is set, its alt texts, the target kind, and the chosen values by the names they had then, in both languages. Update records before and after for each changed field, Added and Removed target names (each as "Persian / English"), and image set, replaced, or removed with alt-text before and after. A save that changes nothing writes nothing and leaves the update timestamp alone. Enable and disable record the two titles. Delete records the two titles and the percentage. The image file is never stored. The entity type is `promotion`.

#### Scenario: Target edited

- **GIVEN** a Promotion targets one brand
- **WHEN** an admin adds a second brand and removes the first
- **THEN** the audit details list the removed brand and the added brand by the names they had at that moment

### Requirement: Analytics strip

**Promotion page** (`manage-discounts`): Bottles sold under it, Line revenue and Savings given (since it started).

It follows the strip pattern of `.specs/admin-analytics/spec.md` ("Analytics strips on admin pages"): up to four figures under the page header in the admin's Chart style, a fixed labelled window that ignores the table's search and filters, "Open report" when the admin can open the matching report, folding into "Insights" on phones, hidden on the page's empty state, the same loading, error and no-data states as a Dashboard module, and one `GET /api/v1/admin/analytics/strips/{key}`. Every figure reuses its single definition there; a figure needing another data key is left out without it. *(Added 2026-11-01, wayfinder map GitHub #344, ticket #357.)*

## API contract

All handlers require `manage-discounts`, send `cache-control: private, no-store`, validate with Zod, and pass the origin check.

| Endpoint | Purpose |
| --- | --- |
| `GET /api/v1/admin/promotions` | List, 20 per page, optional `q` and `status`; each row carries its `image` (`{ mediaObjectId, url, width, height, altFa, altEn }` or `null`, a public URL and never a storage key) for the card view |
| `POST /api/v1/admin/promotions` | Create |
| `GET /api/v1/admin/promotions/{id}` | One Promotion with subtitles, switches, image, and the chosen values by both names, read fresh for the edit dialog |
| `PUT /api/v1/admin/promotions/{id}` | Save, with the expected update timestamp |
| `POST /api/v1/admin/promotions/{id}/enable` | Enable |
| `POST /api/v1/admin/promotions/{id}/disable` | Disable |
| `DELETE /api/v1/admin/promotions/{id}` | Delete when no order line references it; sends no update timestamp |
| `POST /api/v1/admin/promotions/preview-matches` | Read-only count for a kind and at most 50 values |

Errors include `409 stale_version`, `409 in_use`, `400 validation_failed`, and `404 not_found`.

## Data

`promotions` mirrors discount codes: bilingual titles and subtitles, percentage, window, enabled, two display switches, optional image, target kind, creator, and timestamps. Titles are not unique. `promotion_targets` holds one row per value, with a check that the filled column matches the kind. "All products" has no rows. Perfume, brand, note, and occasion allow 1 to 50 values; gender and temperature allow one. Target foreign keys restrict. Indexes: promotions by enabled and window; one partial index per target column; order lines by promotion id.

Order snapshot columns are specified in `.specs/promotions/spec.md`.

## Out of scope

Shopper pricing, the Offers section, and checkout. Combining target kinds, per-size or fixed-amount Promotions, analytics, and manual ordering of Offers.
