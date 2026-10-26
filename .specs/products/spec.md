# products

## Scope

Phase: **v1**. This feature is included in the first release.

## Purpose

Defines perfumes and the reusable catalog entities they depend on: brands, scent notes, occasion labels, and global bottle sizes. V1 serves Iran only and stores prices as positive integer Toman amounts. Supply is unlimited by design; there is no stock quantity or inventory reservation model. Product publication and purchase availability are separate: a published unavailable perfume remains visible but cannot be purchased. A perfume has localized Persian and English names and descriptions, localized scent notes and occasion labels, a brand, images, required product attributes, and a price for every globally enabled bottle size.

## Requirements

### Requirement: Product lifecycle and public visibility

A perfume MUST have a lifecycle status of `draft`, `published`, or `archived`. Purchase availability (`available` or `unavailable`) is an independent field and MUST NOT be represented as inventory.

- A `draft` perfume may be incomplete and MUST be visible only in authorized admin tools, never in public catalog/search/sitemaps.
- A `published` perfume MUST meet all publication validation requirements in this spec. It is public and may be purchased only when its purchase availability is `available`.
- An `archived` perfume MUST be omitted from normal public catalog/search results and public sitemaps. Its historical order snapshots and administrative history MUST remain available. Its public product route MUST not expose a purchasable product.
- An admin MUST be able to save a draft, publish a valid draft, edit a published perfume, mark a published perfume unavailable/available, and archive a perfume if authorized.

#### Scenario: Admin saves an incomplete draft

- **WHEN** an authorized admin saves a perfume with missing publication-required fields as a draft
- **THEN** the draft is stored and visible only to authorized admin users

#### Scenario: Admin publishes an incomplete perfume

- **WHEN** an admin attempts to publish a perfume that fails any publication requirement
- **THEN** publication is rejected with field-level validation feedback and the perfume remains a draft (or remains in its previous status)

#### Scenario: Admin archives a perfume

- **WHEN** an authorized admin archives a perfume
- **THEN** it is excluded from public catalog/search/sitemap results while existing order snapshots and history remain intact

### Requirement: Publication validation

A perfume MUST NOT be published unless it has all of the following:

- a non-empty Persian name and English name;
- a non-empty Persian description and English description;
- one assigned brand;
- at least one assigned scent note;
- all required product details: gender (`women`, `men`, or `both`), temperature classification (`cold` or `warm`), and at least one occasion;
- a unique non-empty URL slug;
- at least one product image, with Persian and English alt text for every image;
- a valid positive integer-Toman price for every globally enabled bottle size.

Draft creation and editing MAY temporarily lack these fields. The server MUST enforce publication validation regardless of frontend form state.

#### Scenario: Publish a complete perfume

- **GIVEN** a perfume satisfies every publication requirement
- **WHEN** an authorized admin publishes it
- **THEN** it becomes publicly discoverable and is purchasable only if its availability is `available`

#### Scenario: Both languages are required for publication

- **WHEN** a perfume lacks either its Persian or English name/description, or a required note/occasion lacks either localized label
- **THEN** publication is rejected and the missing localized fields are identified

### Requirement: Localized product content

Perfume names and descriptions MUST each have Persian (`fa`) and English (`en`) values. Product descriptions are plain text for v1: preserve intentional line breaks, render content as text, and do not support rich-text editing, arbitrary HTML, or executable markup. Public UI MUST display the localized value matching the active locale. The application MUST NOT silently substitute one language for the other when a published record is missing a translation; publication validation prevents that condition.

#### Scenario: Persian locale displays product content

- **WHEN** a shopper views a published perfume with `fa` active
- **THEN** its Persian name, description, note labels, and occasion labels are displayed

#### Scenario: English locale displays product content

- **WHEN** a shopper views a published perfume with `en` active
- **THEN** its English name, description, note labels, and occasion labels are displayed

### Requirement: Slugs and changes to public URLs

When a perfume is first created, the system SHOULD generate the initial slug from its English name. An authorized admin MAY edit the slug. A slug MUST be unique and URL-safe. Changing the English name MUST NOT silently regenerate an existing slug. When a published perfume's slug changes, the previous slug MUST be retained as a historical route mapping and MUST permanently redirect to the current canonical slug using a framework-appropriate permanent redirect. Slug uniqueness MUST be enforced by the database as well as server validation.

#### Scenario: English name changes

- **WHEN** an admin changes a perfume's English name but leaves its slug unchanged
- **THEN** the existing slug remains stable

#### Scenario: Published slug changes

- **WHEN** an authorized admin changes a published perfume's slug to an unused value
- **THEN** the new slug becomes canonical and the previous slug redirects to it

#### Scenario: Duplicate slug

- **WHEN** an admin tries to assign a slug already used by another perfume or historical route mapping
- **THEN** the change is rejected without changing the canonical route

### Requirement: Product images

An admin MUST be able to upload and manage up to 10 images per perfume. Accepted formats are JPEG, PNG, and WebP, and each uploaded file MUST be no larger than 10 MiB. The admin MUST be able to reorder the images and select one primary image. Each image MUST have Persian and English alt text before publication. A published perfume MUST never end a committed operation with zero images or without exactly one primary image. If the primary image is removed while other images remain, the first remaining image in saved order MUST become primary automatically unless the admin selects another primary in the same operation. The final image MUST NOT be removed from a published perfume unless a replacement image is added in the same atomic operation or the perfume is first moved out of the published lifecycle. Upload validation MUST be enforced on the server and MUST NOT rely solely on client-provided MIME type or size metadata. Images are stored through the project's approved S3-compatible RustFS storage integration; endpoint, credential, bucket, URL, and lifecycle details are specified in the technical/storage contract.

#### Scenario: Admin orders product images

- **WHEN** an authorized admin reorders images or selects a primary image
- **THEN** the next public product read uses the saved order and primary image

#### Scenario: Primary image is removed from a published perfume

- **GIVEN** a published perfume has more than one image and its primary image is removed
- **WHEN** the image change is committed
- **THEN** the first remaining image in saved order becomes primary unless another remaining image was explicitly selected in the same operation

#### Scenario: Admin tries to remove the final image from a published perfume

- **GIVEN** a published perfume has exactly one image and no replacement is provided
- **WHEN** the admin attempts to remove that image while keeping the perfume published
- **THEN** the operation is rejected and the published perfume retains its image and primary-image invariant

#### Scenario: Invalid image is uploaded

- **WHEN** an admin uploads an unsupported format or a file larger than 10 MiB
- **THEN** the server rejects the upload and no invalid asset is attached to the perfume

### Requirement: Brands

A perfume MUST reference one reusable brand entity when it is published. A brand MUST have an English official name, MAY have a Persian display alias, and MAY have one uploaded brand image. An uploaded brand image MUST use JPEG, PNG, or WebP and MUST be no larger than 10 MiB; if present, it MUST have appropriate Persian and English alt text. Brand names/aliases and images MUST be managed by authorized admins. Brands have no archive state. An authorized admin MAY permanently delete a brand only while zero perfumes reference it; once any perfume references a brand, it becomes permanent and editable only — it MUST NOT be hard-deleted or archived. The brand's image MAY be absent, in which case the storefront uses the design-system fallback.

### Requirement: Scent notes

A scent note MUST be a reusable entity with a Persian label and English label. An admin MAY provide one image for a scent note. If provided, the image MUST use JPEG, PNG, or WebP, be no larger than 10 MiB, and have appropriate Persian and English alt text. A perfume MUST reference at least one scent note before publication. Notes have no archive state. An authorized admin MAY permanently delete a note only while zero perfumes reference it; once any perfume references a note, it becomes permanent and editable only — it MUST NOT be hard-deleted or archived.

### Requirement: Occasions and localized labels

Occasions are reusable, admin-managed labels with Persian and English display names. Published perfumes MUST reference at least one occasion. Occasion labels MUST be localized according to the active storefront locale. Occasions have no archive state. An authorized admin MAY permanently delete an occasion only while zero perfumes reference it; once any perfume references an occasion, it becomes permanent and editable only — it MUST NOT be hard-deleted or archived. Occasion values MAY use icons from the existing icon library; custom occasion image uploads are not required by v1.

#### Scenario: Admin deletes an unreferenced taxonomy entity

- **GIVEN** a brand, scent note, or occasion that no perfume currently references
- **WHEN** an authorized admin deletes it
- **THEN** the entity is permanently removed and the deletion is audit logged

#### Scenario: Admin attempts to delete a referenced taxonomy entity

- **GIVEN** at least one perfume references a brand, scent note, or occasion
- **WHEN** an authorized admin attempts to delete it
- **THEN** the operation is rejected; the entity remains editable but cannot be deleted or archived while referenced

### Requirement: Product attributes

Every published perfume MUST have one gender value (`women`, `men`, or `both`), exactly one temperature classification (`cold` or `warm`), at least one scent note, and at least one occasion. A perfume with gender `both` belongs to both the women and men catalog categories. Additional detail rows are optional and MUST use an ordered list of bilingual plain-text label/value pairs: `labelFa`, `valueFa`, `labelEn`, and `valueEn`. The admin MUST be able to add, edit, remove, and reorder rows. Raw HTML and rich-text values are not supported. Rows MUST be displayed in configured order using the active locale; if a published row has empty required values in either locale, validation MUST prevent saving/publishing that row until completed or removed. The public product page MUST show required attributes and approved additional detail rows in their configured order.

### Requirement: Global bottle sizes and prices

Bottle sizes are managed as one global list, not per perfume. The initial enabled sizes are **10, 20, 30, 50, and 100 ml**. Each perfume-size combination has one current selling price. V1 MUST NOT provide a separate sale/compare-at price or scheduled/automatic product markdown. Price reductions are applied only through the approved discount-code system. Every published perfume MUST have a positive integer-Toman price for every globally enabled size. An authorized admin MUST be able to stage an additional global size and provide a valid price for every published perfume, including published-but-unavailable perfumes. Draft and archived perfumes MUST NOT block size activation. A draft MUST have a valid price for every globally enabled size before it can be published; an archived perfume MUST have a valid price for every globally enabled size before it can be republished. A new size MUST become enabled and purchasable only when every published perfume has a valid price for it; activating a partially priced eligible set is forbidden. The size/price activation MUST be atomic from the shopper's perspective. A size that is not globally enabled MUST NOT be offered.

#### Scenario: A new size is incompletely priced for published perfumes

- **WHEN** an admin tries to enable a size while at least one published perfume, including an unavailable published perfume, lacks a valid price for it
- **THEN** the operation is rejected, the size remains disabled, and shoppers cannot order it

#### Scenario: Draft and archived perfumes do not block size activation

- **GIVEN** every published perfume has a valid price for a staged size, but one or more drafts or archived perfumes do not
- **WHEN** an authorized admin enables the size
- **THEN** activation may succeed atomically; any affected draft cannot be published and any affected archived perfume cannot be republished until it has valid prices for all enabled sizes

### Requirement: Purchase availability is separate from lifecycle and stock

A published perfume MAY be marked `unavailable` by an authorized admin. Unavailable perfumes MUST remain visible in catalog, search, and their product pages with a clear unavailable state and disabled add-to-cart action. Existing cart lines MUST remain visible with a warning and an explicit remove action. Checkout MUST be blocked until unavailable lines are removed. An unavailable perfume MUST NOT be added to a new cart/order. No stock quantity, reservation, or stock movement may be created or changed as a result of availability changes. Archived perfumes are distinct from unavailable perfumes and are not part of normal public discovery.

#### Scenario: Admin withdraws a perfume from purchase

- **WHEN** an authorized admin marks a published perfume unavailable
- **THEN** the perfume remains discoverable but cannot be added to a cart or purchased, and no inventory record is created or changed

### Requirement: Public reads reflect admin updates

After an admin saves a change to a published perfume, its localized content, images/order, brand, scent notes, occasion labels, product attributes, prices, slug/redirects, and purchase-availability state MUST be reflected on subsequent public reads, subject to normal documented cache invalidation. Existing order snapshots MUST NOT change when catalog values change.

### Requirement: Public product detail presentation

The public product page and dialog present a perfume's notes ordered by the note's published-perfume count (then localized name, then id), its occasions ordered by localized name, its images as a slider with the primary image first, and its enabled bottle sizes ascending by ml. The schema stores no per-perfume note or occasion order and v1 adds no admin ordering for them. Details are specified in `.specs/shop-page/spec.md`.

### Requirement: Reviews on product pages

A published perfume's product page MUST show only admin-verified reviews and the average ranking defined in `.specs/reviews/spec.md`. Whether the reviewer qualifies for a buyer badge is defined by the review spec. Unavailable perfumes continue to show their product information and reviews; purchase availability does not remove historical reviews.


### Requirement: Disabling a global bottle size preserves existing history and cart visibility

An authorized admin may disable a global bottle size. A disabled size MUST disappear from new product-size selection controls and MUST NOT be added to new cart lines or orders. Existing browser-local cart lines with that size MUST remain visible with a localized unavailable-size warning and explicit remove action; checkout MUST be blocked until those lines are removed. Disabling a size MUST NOT modify existing orders, historical item snapshots, prices, or payment records. Re-enabling the same size restores it to new selection without rewriting history.

#### Scenario: Admin disables a size already present in a shopper cart

- **WHEN** an admin disables a global size that appears in a browser-local cart
- **THEN** the line remains visible with a warning and remove action, new additions are blocked, checkout is blocked until removal, and historical order snapshots remain unchanged

### Requirement: Published unavailable perfumes remain eligible for public rankings

Published perfumes marked unavailable MAY appear in Popular, Best seller, and Suggested sections and sort results. Their unavailable status MUST be clear and all purchase actions MUST remain disabled. Archived perfumes MUST be excluded from all public rankings and normal catalog discovery.

