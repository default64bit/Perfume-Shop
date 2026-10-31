# ADR-0029: Catalog import is synchronous, stateless and committed one record at a time

- **Status:** Accepted
- **Date:** 2026-10-31
- **Deciders:** Product owner; Catalog import wayfinder map (GitHub #314)

## Context

An admin stocks the shop by uploading a file of brands, scent notes, occasions and perfumes, with their prices and images, instead of entering them by hand (`.specs/admin-catalog-import/spec.md`). The import is append-only: it never updates an existing record, so a re-import skips what already exists. Before anything is written the admin must see what the final records will look like.

The repository has no admin-started background job, no queue and no polling, and no archive or CSV library. Every admin write goes through `auditedTransaction`. Images are decoded and re-encoded by `sharp`, which costs roughly 70 ms for a 12-megapixel image on a development host. The deployment is one app container behind Caddy, which sets no request-body limit or timeouts, and Compose sets no CPU or memory limits.

## Decision

1. **The import is synchronous with hard caps.** Preview and commit are single HTTP requests (`multipart/form-data`: one JSON document plus the image files). Caps on body bytes, perfumes, taxonomy entries and image files bound the work, and a 4-minute deadline bounds the commit. There is no job queue, worker or polling.
2. **It is stateless between preview and commit.** The server keeps nothing between the two requests. The commit carries the files again and a fingerprint of what was previewed; the server re-reads them, re-evaluates everything against the catalog as it is then, and answers `409 import_file_changed` if the files differ. The preview writes no row and no object.
3. **Each record commits in its own transaction, in dependency order.** A perfume's create and publish happen in one transaction with readiness re-checked at commit time. A failure rolls back only that record; the commit continues, and stops after 3 consecutive unexpected failures or at the deadline.
4. **The import is idempotent by construction**, not by a key: identity is the English name or slug, the database enforces uniqueness, and one import runs at a time per admin.

## Alternatives considered

- **Background job with polling.** Would remove the caps but introduces the first queue, worker and status store in the application. Rejected: the owner's constraint, and a bigger operational surface than a file of tens of perfumes needs.
- **Server-staged preview with an expiring batch id.** Would avoid sending the files twice, but needs staged storage, expiry and a cleanup job, and the preview would no longer write nothing. Rejected: the files are small enough to send twice.
- **One transaction for the whole file.** Atomic, but one bad row would block every good one, against the owner's rule.
- **ZIP, CSV or URL fetch.** ZIP needs a new dependency and bomb guards the libraries do not provide; CSV flattens nested data into hundreds of columns and repeats each brand's details on every row; URL fetch adds outbound HTTP and SSRF risk. Rejected in the file-format decision.

## Consequences

- Positive: no new infrastructure, no staged state to expire or clean up, the preview and commit verdicts come from the same code, and re-running an import is always safe.
- Negative / trade-offs:
  - Large catalogs are loaded as several files; the caps are starting values, not sized to the real catalog.
  - The files travel twice and the images are decoded twice.
  - A request that runs for minutes ties up one server connection, and the whole body is held in memory (about twice the body plus up to four decodes).
  - After an import that wrote images, the same admin's hand uploads see the rate-limited answer for up to a minute, because that limit counts recently created media rows.
- Follow-ups: measure the commit time of a full-size file on the target server (build slice 8); revisit the caps against the first real catalog; revisit the decision if imports regularly exceed the caps.
