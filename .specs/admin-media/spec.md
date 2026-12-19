# admin-media

## Scope

Phase: **v1**. This feature is included in the first release.

Covers the admin **image upload pipeline** shared by brand, scent-note, product and About hero images: the upload endpoint, validation and processing, private staging and promotion to the public bucket, the `media_objects` registry columns, the attach check, orphan cleanup, and the shared `AdminImageField` client component. The image rules (formats, 10 MiB, alt text, primary image, up to 10 per perfume) are owned by `.specs/products/spec.md`; product/brand/note attach semantics are in `admin-products` and `admin-taxonomy`.

Source decisions: GitHub map #71, ticket "Admin media upload pipeline" (#81), with research `docs/research/admin-foundations.md` (branch `research/admin-foundations`).

## Purpose

Accept only real, safe, processed images from authorized admins, keep unpublished images private until they are approved for public use, and never leave unreferenced objects behind.

## Terms

- **Staged**: uploaded and processed, stored in the private bucket, not yet attached to an owner.
- **Attached**: referenced by a brand, scent note, perfume image or the About hero.
- **Promoted**: copied to the public bucket (its registry row now says `public`).
- **Purpose**: `brand`, `scent-note`, `product`, `about` (the About hero image, added by the Shop content effort), `promotion` (Promotions), or `blog` (Blog Article cover and inline images, added by the Blog effort).

## Requirements

### Requirement: Upload endpoint

`POST /api/v1/admin/media?purpose=brand|scent-note|product|about|promotion|blog` accepts **one raw binary body per request** (the file bytes), capped at 10 MiB while streaming. The claimed `Content-Type` is never trusted. There is no multipart parser **on this route**; the one multipart route in the application is the catalog import (`.specs/admin-catalog-import/spec.md`), which reads its own capped multipart body and runs every image through this same pipeline. The CSRF guard gets an **explicit allowlist for this one route** to skip the non-JSON 415; the `Origin` check stays mandatory there. The handler is `private, no-store` and requires the purpose's permission: `brand` → `manage-brands`, `scent-note` → `manage-scent-notes`, `product` → `manage-product-images`, `about` → `manage-shop-content`, `promotion` → `manage-discounts`, `blog` → `manage-blog`. Rate limit: 30 uploads per admin per minute (`429 rate_limited`).

Success (201): `{ id, mimeType, byteSize, width, height, previewUrl }`. Error codes: `unsupported_type`, `too_large` (413), `not_decodable`, `too_many_pixels`, `rate_limited` (429).

#### Scenario: Valid JPEG

- **WHEN** an admin with `manage-brands` posts a 3 MiB JPEG with `purpose=brand`
- **THEN** a staged `media_objects` row exists in the private bucket, the response carries its dimensions after processing, and no public object exists

#### Scenario: Disguised file

- **WHEN** a text or executable file is posted with `Content-Type: image/jpeg`
- **THEN** the response is `unsupported_type` and nothing is stored

#### Scenario: Cross-site form post

- **WHEN** a request to the upload route comes from another origin
- **THEN** the CSRF guard rejects it with 403 before any body is read

### Requirement: Validation and processing

The server MUST sniff the real type from magic bytes (JPEG, PNG, WebP only), decode the full image, and reject animation, corrupt data, anything over 40 megapixels or over 8000 px on a side. It MUST re-encode with auto-rotate, strip all metadata (EXIF and GPS), and cap the longest side at 2400 px (1200 px for the `about` purpose, because the About hero shows at most about 384 CSS px wide; 1600 px for the `blog` purpose, covering wide 16:9 article covers and inline editorial images), keeping the format. One stored object per upload; no variants. The original filename is never stored. MIME, size, width and height come from the processed result. `sharp` MUST be declared in `package.json` with the lockfile updated in the same change (it is currently only a transitive dependency; AGENTS.md forbids undeclared imports).

### Requirement: Staging, keys and promotion

Every upload lands in the private bucket as `staging/<random v4 uuid>.<ext>` with a `media_objects` row (`bucket = private`). Keys never use time-ordered ids or filenames. **Promotion** copies the object to the public bucket as `images/<random v4 uuid>.<ext>`, updates the row in the same transaction, then deletes the private copy. Brand, scent-note and About hero images are promoted when the owning record is saved. Product images are promoted when the perfume is **published** (or on attach when it is already published). Blog cover and inline images stay private while referenced only by draft locales and are previewed through `GET /api/v1/admin/media/:id/file` (authorized by `manage-blog`); whenever a locale is published (or an already-published locale is saved), every referenced cover/inline image whose `bucket === "private"` is promoted to `public` atomically (checking `bucket === "private"`, not `!attached`, so media already attached to a draft sibling locale always promotes when the published locale uses it), while sibling-draft-only images remain private. Draft product images stay private and are previewed by admins through `GET /api/v1/admin/media/:id/file`, which streams from the private bucket and needs `view-products`. Archived perfumes and unpublished blog locales keep their public images; a promoted object is never demoted.

### Requirement: Registry columns and attach check

A new migration adds `purpose` (enum `brand|scent-note|product`; the Shop content migration adds `about`) and `uploaded_by_user_id` (FK to users, `RESTRICT`) to `media_objects`. When an owner is saved with a `mediaObjectId`, the service MUST verify that the row exists, is still staged (private, unattached), has the matching purpose and was uploaded by the same admin; otherwise the owner save fails with `422 media_invalid` and nothing is attached. Re-saving an owner with an already-attached object it owns is allowed.

#### Scenario: Another admin's upload

- **GIVEN** admin A uploads a staged image
- **WHEN** admin B tries to attach it to a brand
- **THEN** the save fails with `422 media_invalid`

#### Scenario: Wrong purpose

- **WHEN** a `product` upload is attached to a scent note
- **THEN** the save fails with `422 media_invalid`

### Requirement: Cleanup

One idempotent one-shot job `media-gc` (`just media-gc`, a Compose job; no polling inside the app) deletes uploads that stayed unattached for 24 hours and images that were replaced or removed. It deletes the registry row first and the RustFS object second, and never touches a row referenced by a brand, scent note, perfume image, the About hero, a promotion, a blog article cover (`blog_articles.cover_media_object_id`), a blog inline image (`blog_article_media`), or an order line (the order-item FK is `RESTRICT`). Scheduling the job is an operations choice outside this effort.

### Requirement: Shared image field

One component `AdminImageField` serves brand, scent-note and product forms: pick or drop a file; a client precheck of type and size gives fast feedback only (the server decides); the upload starts immediately with a progress bar and a cancel control, at most 3 uploads at once; after upload it shows a preview, the file name, type and size beside it, Persian and English alt-text inputs (required once an image is set) and a Remove control. States: idle, uploading, error with Retry, ready. Server error codes map to localized messages. It emits `{ mediaObjectId, altFa, altEn } | null`. It is keyboard operable. The product gallery (reorder, primary, maximum 10) is composed from it (see `admin-products`).

#### Scenario: Retry after a failure

- **GIVEN** an upload fails with a network error
- **THEN** the field shows an error with Retry; Retry re-sends the same file and no duplicate staged object remains after `media-gc`

## API and data contract notes

- Handler `server/api/v1/admin/media.post.ts`, preview `server/api/v1/admin/media/[id]/file.get.ts`; CSRF allowlist entry in `server/utils/csrf.ts` (path match is exact and method-scoped); shared S3 client helper in `server/utils/` (none exists today); service `server/services/admin-media.service.ts`; repository `server/repositories/media.repository.ts`.
- Body size: a route-specific limit of 10 MiB; no global Nitro limit change.
- Public URL = `public.mediaBaseUrl` + `objectKey` (existing convention in `catalog-menu.service.ts`).
- The app uses the least-privilege S3 identity; RustFS root keys never enter the app container.

## Out of scope

- Image variants and responsive crops; video; animated images; malware scanning beyond decode validation (ADR-0016 allows adding it "as required").
- Admin media library or browsing of unattached uploads.
- Scheduling of `media-gc`.

## Verification and acceptance

- **Integration:** valid JPEG/PNG/WebP; type sniffing against a spoofed content type; oversized, undecodable and megapixel-limit cases; metadata stripped; staged vs promoted state; attach check (same admin, purpose, staged); `media-gc` deletes only unreferenced objects and respects order-line references; permission per purpose; rate limit.
- **Security:** CSRF allowlist is exact (other `/api/v1` routes still 415 on non-JSON); cross-origin request rejected.
- **Component/E2E:** `AdminImageField` states, keyboard use, Persian/English alt inputs, fa RTL.

## Constitution check

- **I. Minimal first:** one endpoint, one processing path, no variants, no library UI.
- **VII. Security:** server-side validation never trusts client metadata; private staging; unguessable keys; least-privilege storage identity; metadata stripped.
- **ADR-0016 / storage workflow:** private pending bucket, public approved bucket, registry-first cleanup.

## Assumptions (owner may change)

- A single processed object per image is enough because the storefront resizes via its image module.
- 24 hours is the orphan grace period.
- Brand and scent-note images are public as soon as the owner is saved (they are shown on the storefront once linked).

## Open items and hand-offs

- Verify the public-bucket policy and path-style behavior against the pinned RustFS build before production (storage workflow note).
- Declaring `sharp` needs a lockfile update and a check that the Docker runtime image includes its native binaries.
