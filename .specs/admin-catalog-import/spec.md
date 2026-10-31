# Admin catalog import

## Scope

Phase: **v1**. This feature is included in the first release.

The admin **Import** page (`/admin/import`, `/en/admin/import`; nav key and route `import`), the file it accepts, the preview and commit it runs, the template it offers, the API behind them, the permission, and the audit events. The perfume, brand, scent note, occasion, price and image rules themselves stay in `.specs/products/spec.md`, `.specs/admin-taxonomy/spec.md` and `.specs/admin-media/spec.md`; this spec says how an import applies them.

Decisions: the Catalog import wayfinder map (GitHub issue #314) and its tickets, confirmed by the product owner between 2026-10-28 and 2026-10-31. Architecture: `docs/adr/0029-catalog-import-synchronous-and-stateless.md`. Prototypes (throwaway, never merged): branches `prototype/catalog-import-file-format` and `prototype/catalog-import-page`.

## Purpose

An admin who holds `import-catalog` stocks the shop from a file instead of entering records one at a time: brands, scent notes, occasions and perfumes with their prices and images. They see exactly what would be created before anything is written, then confirm.

## Terms

Use `CONTEXT.md`: **Catalog import**, **Import preview**, **Import commit**, **Mention**, **Description**, plus **Perfume**, **Bottle** and **Setup checklist**.

Record outcomes, used on the page, in the API and in the audit log:

| Outcome | Meaning |
| --- | --- |
| **published** | a new perfume that meets every publication requirement |
| **draft** | a new perfume that misses at least one; its misses are listed |
| **created** | a new brand, scent note or occasion |
| **reused** | an existing brand, scent note or occasion that matched by English name; nothing is written |
| **skipped** | an existing perfume (its slug is taken); nothing is written |
| **left out** | an entry that cannot be created because of an error in the file or a reference it needs |
| **failed** | a record that was valid but could not be saved (commit only) |
| **not attempted** | a record the commit did not reach (commit only) |

## What an import never does

It never updates an existing record. It never creates, enables or changes a bottle size. It never deletes, undoes or exports anything. It never runs in the background: there is no job, queue or polling. It never trusts a preview: the commit re-reads the files and re-decides everything.

## Requirements

### Requirement: Permission and navigation

The permission key is `import-catalog` ("Import catalog" / «وارد کردن کاتالوگ», hint "Add brands, notes, occasions and perfumes from a file. Complete perfumes are published." / «افزودن برندها، نُت‌های بو، مناسبت‌ها و عطرها از یک فایل. عطر کامل در فروشگاه منتشر می‌شود.»). It sits in the **Products** permission group, after "Change images". Its only prerequisite is `view-products`: switching it on switches View products on, and a saved role that holds `import-catalog` without `view-products` is refused with `422 permission_prerequisites`. The next seed run grants it to the super role.

`import-catalog` alone authorizes everything an import does: downloading the template, uploading, reading the preview, committing, creating brands, notes, occasions and perfumes, setting prices, attaching images, and publishing a complete perfume. The import does **not** also require `manage-brands`, `manage-scent-notes`, `manage-occasions`, `create-products`, `manage-product-prices`, `manage-product-images` or `publish-products`, and it does not consult `manage-product-availability`. New perfumes keep the column default `available`.

The Import item is the **last item of the Catalog group**, labelled "Import" (fa «وارد کردن»), shown only to an admin who holds `import-catalog`. The page title is "Import catalog" (fa «وارد کردن کاتالوگ»). The page for an admin without the key is the admin 404; the API answers `403 forbidden` and records the refusal like any other refused admin action. The product form, brand and scent-note dialogs, the occasions page, price and image editing, the Publish button and the hand-operated image upload keep the keys they use today.

#### Scenario: Import-only role

- **GIVEN** a role holding only `view-products` and `import-catalog`
- **WHEN** its admin uploads a valid file and confirms
- **THEN** the brands, notes, occasions and perfumes are created, complete perfumes are published, and the admin cannot open Brands, Scent notes or Occasions and cannot change a price by hand

#### Scenario: Seven hand-entry keys are not enough

- **GIVEN** a role holding `view-products` and the seven keys named above but not `import-catalog`
- **WHEN** its admin opens `/admin/import` or posts to an import endpoint
- **THEN** the page is the admin 404, the endpoint is `403 forbidden`, and nothing is written

#### Scenario: Prerequisite

- **WHEN** an admin saves a role that holds `import-catalog` and not `view-products`
- **THEN** the server answers `422 permission_prerequisites` naming `view-products`

### Requirement: The import file

The admin uploads **one JSON document** named `catalog` and the **image files** it refers to, as the parts of one `multipart/form-data` request. The document is UTF-8; a leading byte order mark is ignored (editors such as Notepad add one). Parsing is **strict**: it never guesses.

```jsonc
{
  "format": "perfume-shop-catalog",   // required, exactly this
  "version": 1,                       // required, exactly 1
  "brands":     [ { "nameEn": "...", "nameFa": "...", "image": { "file": "brands/x.jpg", "altEn": "...", "altFa": "..." } } ],
  "scentNotes": [ { "nameEn": "...", "nameFa": "...", "image": { "file": "...", "altEn": "...", "altFa": "..." } } ],
  "occasions":  [ { "nameEn": "...", "nameFa": "..." } ],
  "perfumes": [ {
    "slug": "oud-nuit",                         // optional
    "nameEn": "...", "nameFa": "...", "descriptionEn": "...", "descriptionFa": "...",
    "brand": "Maison Aurel",                    // a mention, by English name
    "notes": ["Oud", "Bergamot"], "occasions": ["Evening"],
    "gender": "men", "temperature": "warm",     // existing enums
    "prices": { "10": 650000, "20": 1150000 },  // integer Toman, by bottle size in ml
    "detailRows": [ { "labelEn": "", "labelFa": "", "valueEn": "", "valueFa": "" } ],
    "images": [ { "file": "oud-nuit-front.jpg", "altEn": "", "altFa": "", "primary": true } ]
  } ]
}
```

All four lists are optional. Every field of a perfume is optional except that a perfume must be identifiable (a `slug`, or an English name a slug can be derived from). The field limits are the existing ones: names 200 characters, descriptions 5,000, alt texts 300, detail-row labels 200 and values 500, slug 120 characters in the existing slug format, at most 10 images and 30 detail rows per perfume. Prices are positive integer JSON numbers in Toman keyed by bottle size in ml: `"650,000"`, decimals and Persian digits are errors.

**Brands, notes and occasions are described only in the three top-level lists**; a perfume only **mentions** them by English name (a string). There is no inline description form.

**Strictness.**
- A wrong or missing `format` or `version`, or text that is not valid JSON, rejects the whole file before any record is read: `422 import_invalid_file`.
- An unknown **top-level** key rejects the whole file. The one exception is the reserved key `_example` (see Template).
- An unknown key **inside a record** leaves only that record out (`unknown_key`, with its JSON path).
- A value that is **sent but invalid** (too long, bad enum, non-integer or non-positive price, an unknown bottle size, a malformed slug) leaves that record out. A value that is **omitted** is incompleteness and lands the perfume as a draft. This is how the product form already treats drafts.
- Whitespace at the ends of text is trimmed.

#### Scenario: Misspelled key

- **GIVEN** a perfume carries `"descriptonEn"`
- **WHEN** the file is previewed
- **THEN** that perfume is left out with `unknown_key` and the path of the key, and the other records are unaffected

#### Scenario: Wrong version

- **GIVEN** a file with `"version": 2`
- **WHEN** it is uploaded
- **THEN** the answer is `422 import_invalid_file` and no record is read

### Requirement: Identity and conflicts

Within one kind (brand, scent note, occasion) the **English name** is the only identity: the ends are trimmed and English case is ignored (`lower(btrim(name_en))`, the existing database uniqueness). Internal spaces and letter variants stay different. The preview lists every spelling it folded together (`spellings_folded`). A **blank English name** is not a name: it matches nothing, including another blank, and that entry is left out. Perfumes are identified by slug, unique across current and historical slugs. The same English name in two kinds is two records.

A **description** is an entry in a top-level list. A **mention** is a perfume that only writes the English name. Descriptions of one *new* name are combined attribute by attribute: a blank or omitted attribute supplies nothing, identical repeats are one description (`identical_repeat`), and two different supplied values for one attribute **block that new name**: it is not created and every perfume that references it is left out, while the rest of the file still commits (`name_conflict`, then `reference_blocked` on each such perfume).

- A brand entry with only an English name is still a description. A scent note or occasion entry without a Persian name is not created (`persian_name_required`). A note or occasion is never created from a bare mention: a perfume that mentions one that is neither described in the file nor already in the catalog is left out (`reference_unresolved`).
- A brand mentioned only by name is created **only when at least one perfume that mentions it commits**. A valid *description* is created even when every perfume that uses it is left out.
- A brand or note image is kept only when both alt texts are present after combining; otherwise the image is dropped, the record is still created, and the preview warns (`image_dropped_missing_alt`). Alt text with no image is ignored with a warning (`alt_without_image`). An occasion has no image: any image or alt text on one is ignored with a warning (`occasion_image_ignored`) and never blocks it or its perfumes.
- A name that **already exists** is reused unchanged (`name_exists`): attributes in the file are not written, including when the existing row has no image and the file supplies one (`existing_not_updated`). If the file also disagrees with itself about that existing name, the preview warns (`file_disagrees`) and the perfumes that reference it still commit.
- A perfume commits only when **every** brand, note and occasion it names resolves. One failure leaves that perfume out entirely, and the preview names each failure. Descriptions that are valid on their own are still created.
- A perfume whose slug (explicit, or derived from its English name the way the product form derives it) is already taken, now or historically, is **skipped** (`slug_exists`). Existing perfumes are never changed.
- Two perfumes in the same file that resolve to the same slug are both left out (`slug_repeated_in_file`), because the file is ambiguous about which was meant.

#### Scenario: Reuse and mention

- **GIVEN** the catalog already has the brand "Noor Atelier" and the file mentions "noor atelier " on a perfume
- **WHEN** the file is imported
- **THEN** the perfume is linked to the existing brand, the brand is reused unchanged, and no second brand exists

#### Scenario: Conflicting description

- **GIVEN** the file describes the new brand "Atelier Zar" with two different Persian names
- **WHEN** it is previewed
- **THEN** the brand and every perfume that references it are left out, and the other records still commit

#### Scenario: Skipped perfume

- **GIVEN** a perfume with the slug `aurel-classic` already exists
- **WHEN** the file contains a perfume resolving to that slug
- **THEN** it is skipped with `slug_exists`, and the existing perfume is untouched

### Requirement: Published or draft

A new perfume is **published** when it meets every publication requirement of `.specs/products/spec.md` (the ten keys of `shared/utils/publication-readiness.ts`: names, descriptions, slug, brand, notes, occasions, attributes, detail rows, prices, images). Otherwise it is created as a **draft** and the preview lists each unmet requirement with its detail. There is no flag in the file.

Prices are checked against the bottle sizes **enabled at that moment**. A price for a size that does not exist is an error on that perfume (`unknown_bottle_size`). A price for a size that exists but is currently disabled is ignored with a warning (`size_disabled_ignored`). A missing price for an enabled size is an unmet `prices` requirement. The commit **re-checks readiness against the catalog as it is then**, never against the preview, so a perfume that became incomplete in between (for example a newly enabled size) lands as a draft instead of failing.

**Incompleteness is not an error.** A missing price, a missing alt text, a missing Persian text lands the perfume as a draft. A **file defect** leaves the record out (see Images). The distinction exists because the import is append-only: a re-import skips what already exists, so a perfume saved with a dropped image could not be fixed by correcting the file and importing again.

### Requirement: Images

Image files travel as extra parts of the same request; the part filename is the path the JSON names. `file` is a relative path with `/` separators matched exactly (case-sensitive) to a part's filename. `..`, an absolute path or a backslash is an error (`image_path_invalid`). The same file may be referenced by several records (each reference becomes its own stored image); twice within one perfume is an error (`duplicate_image_in_perfume`). A selected file that nothing references is ignored and listed (`unreferenced_file`). More than one `primary: true` on a perfume is an error (`multiple_primary_images`); none marked means the first image is primary (`primary_defaulted`).

Every image goes through **exactly the pipeline of `.specs/admin-media/spec.md`**: the real type is sniffed (JPEG, PNG, WebP), animation refused, the file fully decoded, at most 10 MiB, 8,000 px a side and 40 megapixels, then re-encoded with EXIF orientation applied, all metadata removed and the longest side capped at 2,400 px. A file referenced several times is decoded once. A referenced file that is missing, unreadable, over a limit or animated is a **file defect**: it leaves out the record that owns it (`image_file_missing`, `image_unsupported_type`, `image_too_large`, `image_not_decodable`, `image_too_many_pixels`, `image_animated`), and a perfume that references a left-out brand or note is left out too (`reference_blocked`).

The acting admin is the uploader of every stored image, with the matching purpose (`brand`, `scent-note`, `product`); the purpose-key checks of `POST /api/v1/admin/media` do not apply to the import's own image write. The preview runs the **full** pipeline on every image and **discards** the result; the commit takes the files again and runs it again. No processed image is kept between the two phases: the preview writes no database row and no object. At most **4** images are decoded at once across the whole server. Images of a published perfume are public after the commit; images of a draft stay private until it is published, as for a perfume created by hand.

#### Scenario: Missing file

- **GIVEN** a perfume names `rose-layl-front.jpg` and no part has that filename
- **WHEN** the file is previewed
- **THEN** that perfume is left out with `image_file_missing` and the path of the `file` key, and the other records are unaffected

#### Scenario: Incomplete alt text

- **GIVEN** a perfume's only image has no Persian alt text and everything else is complete
- **WHEN** the file is committed
- **THEN** the perfume is created as a draft with `images` unmet, not left out

### Requirement: Caps

| Cap | Value |
| --- | --- |
| Whole upload body | 96 MiB |
| `catalog` part | 2 MiB |
| Perfumes per file | 50 |
| Brand, note and occasion entries (one shared budget) | 100 |
| Image files per file (perfume images and logos together, distinct parts) | 150 |
| Per perfume | 10 images, 30 detail rows |
| Per image | 10 MiB |
| Commit deadline | 4 minutes |

The values live in one shared constants file. They are **starting values**: they were accepted without sizing them to the real first catalog, which was not given (assumed about 50 perfumes and 150 images per file; larger catalogs are loaded as several files). The server refuses a declared `Content-Length` over the body cap before reading a byte and stops streaming at the cap; h3's uncapped multipart reader MUST NOT be used. An over-cap file is refused **before any preview exists**, with the limit and the actual value (`413 too_large`, or `422 import_over_cap`), and the upload stage shows "This file has 68 perfumes; the limit is 50. Split it into smaller files." The browser pre-checks counts and sizes for speed; the server is authoritative. The page carries a permanent "larger catalog? split it into several files" note.

Memory is about twice the body (buffered plus parsed) plus up to four decodes of at most about 120 MB each, so the byte cap is also a memory cap.

### Requirement: The Import page

The page is a new admin page on stock shadcn-vue primitives under `components/admin/`, with no storefront tokens and no Figma frame (none exists; the throwaway prototype `prototype/catalog-import-page` is the visual reference). It works in Persian RTL and English LTR with logical properties, and numbers, dates and units follow the locale rules.

The flow is locked: download template, choose a folder or files (drop zone), upload, check, preview, confirm, create, results. **Cancel** returns to the upload state at any point before the commit.

- **Upload** shows a real progress bar (bytes sent of total), the selected file names with sizes, and Cancel. The Download template button sits in the upload stage, beside a collapsible **"How the file works"** section that lists, in both languages, the rules above in plain words (names identify records, an existing record is never changed, what makes a perfume a draft, how image files are named and selected).
- **Checking and creating** show an animated illustration (a perfume bottle filling), **never a percentage**. The text says what is happening and what is true: checking says the file is being read, the images decoded and every name compared with the shop, and that **nothing is saved yet**; creating says the page must stay open until it finishes and that each record is saved on its own.
- **Preview** (the "future Products list"): a heading and a "nothing has been saved" line; four outcome tiles with counts that also filter (will be published, will be a draft, skipped, left out); one tab per kind (perfumes, brands, scent notes, occasions) with counts, and a **Heads-up** tab for warnings and file notices. The perfumes tab is a table with thumbnail, name in the UI language with the other language and the slug (marked "from name" when derived), brand marked new, a status badge and the lowest price; a row expands to the ten-point publication checklist (met and unmet, with the detail of each miss), the price for every size, and the image and detail-row counts. Brands, notes and occasions are lists with a New or Existing badge and any warning. **Not imported** lists skipped and left-out records, each with its reason and JSON path. Thumbnails come from the browser's own `File` objects; the server returns no image bytes. The preview renders file text as plain text only.
- **Confirm** is a sticky bar: **"Create N records"** (fa «ساخت N رکورد»), Cancel, "Nothing has been saved yet." N counts every new record (perfumes, brands, notes and occasions that will be created; reused records are not counted), with a one-line breakdown under the button ("5 perfumes, 2 brands, 1 note, 1 occasion"). At N = 0 the button is disabled and the page says nothing can be created from this file, with Start over. Skipped and left-out records never block the rest.
- **Results** show four counts (created, skipped, left out, failed) and a fifth, **not attempted**, only when above zero; then one row per created record with an Open link (and Published or Draft for perfumes) and each failed record with its reason. "Import another file" starts over.
- **Reasons** are shown in the admin's UI language as a message for the reason code with the JSON path in monospace (key names stay English). There is **no downloadable report**: the admin fixes the file and uploads it again.
- **Error.** An error before anything is saved says that nothing was created and offers Try again.
- **Accessibility.** The progress bar is a `role="progressbar"`; the checking and creating states are `role="status"` regions; every outcome has an icon and a text label, never colour alone; the drop zone and every control are keyboard operable.

#### Scenario: Zero to create

- **GIVEN** every record in the file is skipped or left out
- **WHEN** the preview opens
- **THEN** "Create 0 records" is disabled, the page says nothing can be created, and Start over returns to the upload stage

#### Scenario: Cap exceeded

- **GIVEN** a file with 68 perfumes
- **WHEN** the admin selects it
- **THEN** the upload stage names the limit and the actual count and nothing is uploaded

### Requirement: Preview

`POST /api/v1/admin/catalog-import/preview` writes **nothing**, not even media. It parses and validates the document, runs the full image pipeline on every referenced file, resolves every identity against the catalog as it is now, evaluates publication readiness, and returns a fully resolved description. It returns a `fingerprint` (see Commit). A file full of errors is still `200` with every record left out; only whole-request problems are HTTP errors.

### Requirement: Commit

`POST /api/v1/admin/catalog-import/commit` takes the **same multipart request** plus a `fingerprint` part. The server recomputes the fingerprint (a SHA-256 over the `catalog` part and the digests of the image parts); a mismatch is `409 import_file_changed` and nothing is written. The server then re-reads the files and re-evaluates everything against the catalog as it is now; it never uses preview output. There is no server-side session, expiry or cleanup job.

Records commit **in dependency order, each in its own database transaction**:

1. Every brand, note and occasion that has a description commits first, in file order.
2. Then each perfume commits in file order, in **one** transaction: the draft with all its children and images, a re-check of publication readiness, and the publish in that same transaction when it is ready, with both audit events. A brand mentioned only by name is created inside the transaction of the first perfume that needs it.
3. A transaction that fails rolls back **completely**: there is never a half-made perfume. Records committed earlier stay.

If a record fails unexpectedly the commit carries on with the next. It **stops** after 3 consecutive unexpected failures or when 4 minutes have passed since it started, and reports every record not yet started as **not attempted**. Nothing is undone. A failed record is reported with its JSON path, its English name, a reason code and the request id that matches the structured log, never raw error text or a stack.

If two admins commit overlapping files, a unique violation on a slug or an English name is reported as skipped (perfume) or reused (brand, note, occasion), never as an error. The import is idempotent by construction: committing the same files twice creates nothing the second time. A re-upload is the retry for failed and not-attempted records. A derived slug that collides with a *different* existing perfume reads "slug already belongs to an existing perfume"; the fix is an explicit slug in the file.

**One import runs at a time per admin**: a second request while one runs is `429 import_in_progress`. This MUST NOT rely on one process's memory alone. The server **finishes** a commit whatever the client does (a closed tab or a dropped connection does not stop it); the admin finds the outcome by uploading the same files again (everything then reads as existing) or in the Audit log.

The import's image writes are not subject to the 30-uploads-per-minute limit of `POST /api/v1/admin/media`. Accepted consequence: that limit counts `media_objects` rows the admin created in the last minute, so after an import that wrote images, the same admin's hand uploads get the existing rate-limited answer for up to a minute.

#### Scenario: A perfume fails

- **GIVEN** the database refuses the transaction of the 3rd perfume
- **WHEN** the commit runs
- **THEN** that perfume does not exist at all, the 1st and 2nd remain, the 4th is attempted, and the 3rd is reported failed with its request id

#### Scenario: Same files twice

- **GIVEN** a commit has finished
- **WHEN** the same files are committed again
- **THEN** nothing is created, every perfume is skipped and every brand, note and occasion is reused

#### Scenario: Changed between preview and commit

- **GIVEN** an admin previewed a file, then edited one image in the folder
- **WHEN** they confirm
- **THEN** the answer is `409 import_file_changed` and nothing is written

#### Scenario: Completeness changed

- **GIVEN** a perfume prices every enabled size at preview time and another bottle size is enabled before the commit
- **WHEN** the commit runs
- **THEN** that perfume is created as a draft with `prices` unmet, not published and not failed

#### Scenario: Tab closed

- **GIVEN** a commit is running
- **WHEN** the admin closes the tab
- **THEN** the commit finishes, and a second import by the same admin is `429 import_in_progress` until it does

### Requirement: Template

`GET /api/v1/admin/catalog-import/template` returns the **filled example catalog**: three brands (one with a logo, one mention-only), two scent notes, two occasions, and four perfumes showing a complete perfume, a derived slug, a draft that misses prices and a Persian alt text, and a mention-only brand. Its image paths are examples that do not exist. The `prices` of each example perfume are built from the bottle sizes **enabled at that moment**, with plausible whole-Toman integers. It is one file for both UI languages (the keys are English and the example text is bilingual anyway), served as `application/json; charset=utf-8` with `Content-Disposition: attachment; filename="catalog-import-template.json"` and `Cache-Control: no-store`. It contains **no real shop data**: the only thing read from the database is the enabled size numbers. It needs `import-catalog`, writes no audit event, and is not in the mutating-route registry. There is no JSON Schema in v1.

Its first key is the reserved top-level `"_example"`, holding one bilingual sentence ("This is an example. Delete this line and replace the sample records with your own."). The importer recognises that one key and answers `422 import_is_template`, so an unchanged template is refused before any record is read and the page names the line to delete. Deleting only that line still lets the example brands, notes and occasions be created (they are valid on their own) and leaves the example perfumes out (their image files do not exist); the preview shows all of it first.

#### Scenario: Template unchanged

- **WHEN** an admin uploads the downloaded template as it is
- **THEN** the answer is `422 import_is_template` and nothing is written

#### Scenario: Template sizes

- **GIVEN** the enabled sizes are 10, 20, 30, 50 and 100 ml
- **WHEN** an admin downloads the template
- **THEN** each example perfume's `prices` keys are exactly those five

### Requirement: Audit

Each created record writes its **existing key** in the same transaction as the record: `brand.create`, `scent-note.create`, `occasion.create`, `product.create`, and `product.publish` for a published perfume (both in the perfume's one transaction), each with `import: true` in its change summary and the commit's request id as correlation id, so one commit's events are linkable. A reused or skipped record writes nothing.

**One new success key, `catalog.import`** (group Catalog; label "Catalog imported" / «کاتالوگ وارد شد»), is written at the end of the commit in its own transaction. Its summary has **counts only**: created (perfumes published and draft, brands, notes, occasions), reused, skipped, left out, failed, not attempted, and the record and image counts of the file. It never contains names, descriptions, slugs or file text. Without it an import that created nothing, or that partly failed, would leave no trace. It has no Open link.

Both POST routes are registered in `ADMIN_OPERATIONS` under one **family key that is not a success key**, `catalog.import_attempt` (entity type `catalog_import`), so a refused or failed attempt is recorded like that of every admin mutation. The reconciliation bulk route is the precedent.

#### Scenario: Summary has no text

- **WHEN** a commit finishes
- **THEN** its `catalog.import` event holds counts and no name, description, slug or file text

#### Scenario: Linkable events

- **WHEN** a commit created 5 perfumes and 2 brands
- **THEN** their 7 or more events and the `catalog.import` event share one correlation id

### Requirement: Products empty state

The Products empty state (zero perfumes, no search or filter) shows, under the New product button, a plain secondary line "Or import a catalog from a file" (fa «یا کاتالوگ را از یک فایل وارد کنید») linking to the Import page. It is shown only to an admin holding `import-catalog`, appears nowhere else, and is **not** a setup-checklist item: the checklist stays a list of prerequisites for creating one perfume by hand.

#### Scenario: Empty shop

- **GIVEN** no perfumes exist and the admin holds `view-products` and `import-catalog`
- **WHEN** they open Products
- **THEN** the empty state shows New product and the import line

#### Scenario: No import key

- **GIVEN** the admin lacks `import-catalog`
- **WHEN** they open the empty Products page
- **THEN** the import line is absent

### Requirement: Security and privacy

Every route requires `import-catalog` and passes the origin check; both POSTs are added to `CSRF_BINARY_ROUTES` by exact method and path and accept only `multipart/form-data` (anything else is `415 unsupported_media_type`); a cross-site form post is `403 csrf_rejected`. All responses are `private, no-store`. Part filenames are untrusted: they are compared as strings and never used as a filesystem path, and the original filename is never stored. File contents, names and descriptions never enter application logs, notification payloads or error telemetry; logs carry the request id and counts only. Reasons are machine codes with paths and parameters, never message text from the file or the database.

#### Scenario: Cross-site post

- **WHEN** a page on another origin posts a multipart form to an import route
- **THEN** the answer is `403 csrf_rejected`

#### Scenario: Wrong content type

- **WHEN** an admin posts a JSON body to the preview route
- **THEN** the answer is `415 unsupported_media_type`

## API contract

Zod schemas live in `shared/schemas/admin-catalog-import.ts`, reusing the existing field limits (`admin-products.ts`, `admin-brands.ts`, `admin-taxonomy.ts`, `owner-image.ts`).

| Endpoint | Body | Writes | Returns |
| --- | --- | --- | --- |
| `POST /api/v1/admin/catalog-import/preview` | multipart: `catalog` + image parts | nothing | the preview |
| `POST /api/v1/admin/catalog-import/commit` | multipart: `catalog` + image parts + `fingerprint` | records, as above | the results |
| `GET /api/v1/admin/catalog-import/template` | none | nothing | the template download |

**Preview payload:** `fingerprint`; per-kind counts (perfumes: published, draft, skipped, left out; brands, notes, occasions: created, reused, left out); N and its breakdown; file-level `notices`; and for each record its `path`, English and Persian names, slug and whether it was derived, `outcome`, `reasons` and `warnings`. A perfume also carries brand and whether new, notes and occasions and whether each is new, gender, temperature, prices by ml, lowest price, image paths with the primary marked, image and detail-row counts, and its ten publication requirements with the detail of each miss as params.

**Results payload:** the same per-kind counts of what was done (perfumes split into published and draft; reused, skipped, left out, failed, not attempted); one entry per record with `kind`, `path`, English name, `outcome`, the created `id` and `status`, and for a failure a reason and the request id; and a top-level `requestId`. The page builds Open links from the ids.

**Every reason is `{ code, path, params }`, never text**, because the page renders it in the admin's UI language.

| Status | Code | When |
| --- | --- | --- |
| 401 / 403 | `unauthenticated` / `forbidden` | no session / no `import-catalog` |
| 413 | `too_large` | declared or streamed body over the cap |
| 415 | `unsupported_media_type` | not `multipart/form-data` |
| 403 | `csrf_rejected` | cross-site request |
| 409 | `import_file_changed` | the commit's fingerprint differs from the files |
| 429 | `import_in_progress` | the same admin already has an import running |
| 422 | `import_invalid_file`, with `issues` | not valid JSON, wrong `format` or `version`, or an unknown top-level key |
| 422 | `import_is_template` | the file still carries `_example` |
| 422 | `import_over_cap`, with `limit` and `actual` | over a count cap (perfumes, entries, images, `catalog` size) |

A per-record problem is **never** an HTTP error. The commit answers `200` whenever it started processing records, and `5xx` only if it failed before the first one.

## Reason codes

A closed list; this table owns the codes, and the English and Persian wording lives in the locale files (drafted, unapproved).

| Implies | Codes (params) |
| --- | --- |
| **left out** | `unknown_key`, `invalid_value` (field, schema code such as `too_long`, `invalid`, `too_many`), `perfume_identity_missing`, `slug_repeated_in_file` (slug), `unknown_bottle_size` (ml), `multiple_primary_images`, `duplicate_image_in_perfume`, `image_path_invalid`, `image_file_missing`, `image_unsupported_type`, `image_too_large`, `image_not_decodable`, `image_too_many_pixels`, `image_animated`, `reference_blocked` (kind, name), `reference_unresolved` (kind, name), `name_conflict` (kind, name, attribute), `persian_name_required` (kind) |
| **skipped** | `slug_exists` (slug) |
| **reused** | `name_exists` (kind, name) |
| **warning** (the record is still created or reused) | `existing_not_updated` (attribute), `file_disagrees` (kind, name), `image_dropped_missing_alt`, `alt_without_image`, `occasion_image_ignored`, `spellings_folded` (variants), `identical_repeat`, `primary_defaulted`, `size_disabled_ignored` (ml) |
| **draft** (unmet publication requirement) | the ten keys `names`, `descriptions`, `slug`, `brand`, `notes`, `occasions`, `attributes`, `rows`, `prices`, `images`, each with detail params (missing sizes by ml, which alt text on which image, which detail-row field) |
| **file notice** | `unreferenced_file` (file) |
| **commit only** | `commit_failed` (with the request id), `not_attempted` (reason: `consecutive_failures` or `deadline`) |

## Data

No new table, column or migration. The import writes the existing records through the existing tables: brands, scent notes, occasions, perfumes with their slugs, notes, occasions, prices, images and detail rows, `media_objects` (uploader is the acting admin, purpose `brand`, `scent-note` or `product`), and audit events. `import-catalog` is a code-defined permission (`shared/constants/permissions.ts`) granted to the super role by the next seed run. `catalog.import` is a code-defined audit key. Seeds still MUST NOT create catalog rows.

## Cross-references

This spec amends, or is referenced by: `admin-shell` (nav row and icon), `admin-roles` (the permission and its prerequisite, 38 keys), `admin-audit-log` (the `catalog.import` key, 62 keys), `admin-media` (the one multipart route and its cap), `admin-products` (empty-state line and cross-reference), `admin-taxonomy` and `products` (cross-references only). The decision log section "Catalog import" and ADR-0029 record the decisions.

## Build slices

Ordered; each ends in behaviour that can be tested on its own.

1. **Permission, nav item and page shell.** The `import-catalog` key and prerequisite, the seed, the Import nav item last in Catalog with its icon and labels, an empty page, 404 without the key.
2. **The document.** The strict Zod schema, the parser, the reason codes, the `_example` guard and the over-cap errors. Unit tests only.
3. **The template.** The download route and the "How the file works" section.
4. **The preview engine.** Identity and conflict rules, publication readiness, the capped multipart reader, the image pipeline with at most 4 decodes at once, one import at a time per admin, the CSRF allowlist and registry entries. The preview writes nothing.
5. **The upload and preview UI.** The upload stage with its progress bar, the checking animation, the preview in both directions, the over-cap errors.
6. **The commit engine.** Per-record transactions, media writes, the fingerprint, audit events and the summary event, the deadline and the not-attempted outcome.
7. **Commit UI and results.** "Create N records", the creating animation, the results screen and the error states.
8. **Finishing.** The Products empty-state line, the accessibility and RTL matrix, and the full-size-file timing check.

## Constitution check

Security by default (VII): permission and origin check on every route, caps before reading, no trust in the preview or in client-supplied values, no file text in logs. Data models before implementation (IX): no new table; the existing models are reused. Minimal first (I): synchronous, stateless, no queue. Same-origin API and Vue Query (XI): the upload is a mutation whose transport is `XMLHttpRequest`, as for the existing image upload; results are not mirrored into Pinia. Accessible, token-driven UI (VI): stock shadcn-vue, no storefront tokens. Unlimited supply (III): no stock, reservation or quantity is touched.

## Assumptions and open decisions

- The caps are starting values, not sized to a real catalog (see Caps).
- Confirmed by the owner on 2026-10-31 while the spec was drafted: two perfumes in one file with the same slug are both left out, and a leading byte order mark is ignored.
- Every English and Persian string other than those quoted above is a draft for the build to list in `i18n/unapproved.md`.
- The production server size is unknown; Compose sets no CPU or memory limits and Caddy sets no body limit or timeouts, so the caps are the only guard.
- **Measured 2026-10-31** with `tests/e2e/admin-catalog-import-fullsize.spec.ts` (`IMPORT_FULLSIZE=1`): 50 perfumes, 40 brands, 30 notes, 30 occasions, 150 image files of incompressible noise at 880 px (body 85.9 MiB, about 90% of the cap), five enabled sizes, against the Docker **dev** app on a 32-core, 31 GB workstation with PostgreSQL and RustFS on the same host and the client on localhost. Preview 0.8 s; commit 14.5 s, all 150 records created, none failed or not attempted, far inside the 4-minute deadline. The container peaked at about 1.57 GiB sampled every two seconds, but it already held about 1.5 GiB as a dev server, so the import's own share could not be separated at that resolution. The numbers do not transfer to the production server (unknown size, network upload time not included); re-run the spec there before the first large import. The caps stand. They have not been checked against a real catalog, which the owner has not supplied.

## Out of scope

Updating existing records; creating, enabling or changing bottle sizes; deleting, undoing or rolling back an import as a batch; export or any round-trip edit workflow; CSV, ZIP and URL fetch as file formats; a job queue, worker or polling; in-preview editing; a downloadable report; a JSON Schema; and importing anything other than brands, scent notes, occasions and perfumes (promotions, discount codes, FAQ, shop content, reviews).
