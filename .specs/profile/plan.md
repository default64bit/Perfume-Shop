# User profile: build plan and test plan

Status: planning artifact for the wayfinder map "User profile (Account, Addresses, Wallet with top-up, Favorites)" (final ticket). Implementation is a separate step: each slice below is a GitHub issue labelled `ready-for-agent` (linked from the map). Specs: `.specs/profile/spec.md`, `.specs/wallet/spec.md`, `.specs/payments/spec.md`, `.specs/authentication/spec.md`, `.specs/storefront-shell/spec.md`, `.specs/orders/spec.md` (address rules), `.specs/design-system/component-inventory.md`, `docs/adr/0021` and `docs/adr/0027`, and the "User profile" sections of `.specs/decision-log.md`. The Orders page is a separate effort.

## Constitution check

Minimal first (nested routes under one parent page, one shared address form, one provider port with two adapters, one expiry service, three small migrations in total: the recipient-phone `CHECK`, `payment_intents.locale`, nothing else); security (Principle VII: every `/me/*` endpoint is session-scoped with ownership checked on every id and `private, no-store`; Zod at every boundary; money is integer Toman and converted only inside the Zarinpal adapter; callbacks and settlement are idempotent and concurrency-safe; no automatic provider retries or polling; no card data; the merchant id is server-only and redacted; phone change shares the OTP limits and never discloses registered numbers); payment provider abstraction (Principle V: the port, a scripted mock for tests, Zarinpal behind it); accessible, surface-aware UI (Principle VI: storefront `--shop-*` tokens, Reka UI behavior preserved, RTL and LTR, light and dark, dialog above `lg` and drawer below); data models before implementation (Principle IX: the table changes are specified in `docs/architecture/data-model.md`); layering per ADR-0005 (handlers validate, services decide, repositories own SQL); no stock tracking; account deletion and wallet cash-out stay out of scope.

## Assumptions and dependencies

- Migrations: slice 9 adds the `CHECK` on `addresses.recipient_phone`; slice 13 adds `payment_intents.locale`. Each uses `just db-generate <name>`, with the SQL inspected, tests, and a commit; no other migration is expected (the `addresses`, wallet and payment tables already exist in migration 0001).
- `@tabler/icons-vue`, the shadcn carousel, Reka UI, Vue Query and Zod are already declared; no new package is expected.
- The owner has **no Zarinpal merchant account yet**: the real adapter is built and verified against the sandbox (any UUID merchant id, `localhost` callbacks); production payments wait on the pre-launch checklist in the decision log. The mock adapter drives local development and e2e.
- The Orders page and checkout do not exist yet: `/profile/orders` is the normal 404, order numbers in wallet history are plain text, history rows for order debits and refunds are tested with factory data, and the checkout reuses the shared address form in its own effort. The Orders effort must confirm the redirect arithmetic for orders and reuses the expiry service.
- Inferred defaults flagged `unapproved` until the owner signs them off: the name and address length caps, the 10-address cap, the 3 open top-ups and 10 creations per hour caps, the 5 phone-change requests per hour cap. Persian copy for all new states is drafted by the implementer and flagged `unapproved`.
- Known gaps recorded, not built: no SMS to the old number on a phone change; no recipient name on an address; no landline recipient phones.

## Build tasks (small, ordered; each ends green on typecheck, lint and its tests)

| # | Task | Depends on |
| --- | --- | --- |
| 1 | Route rules cleanup (drop `/wallet/**` and `/orders/**`), `useShopRoutes.addresses()`, private-path and return-path fixes, tests | none |
| 2 | Storefront form and overlay primitives: `TextField`, outline `ShopButton`, `EmptyState` (Addresses, Favorites, Wallet kinds and an action slot), `ResponsiveDialog` (dialog at `lg`+, drawer below) | none |
| 3 | Profile shell: parent page, `ProfileNav` sidebar, mobile pill carousel, headings, private uncached `noindex`, Orders link to the normal 404 | 1, 2 |
| 4 | Shell links: footer Account column Sign out (confirmation dialog), avatar menu Addresses | 1 |
| 5 | Account API: `GET` and `PATCH /api/v1/me/account`, shared name schema, session refresh | none |
| 6 | Account page: names form, skeleton and Retry, Save states, phone row (read-only, Change opens slice 8) | 3, 5 |
| 7 | Phone-change API: request and verify, `phone_change` challenge, shared send limits, per-user hourly cap, in-use rejection at verify, one transaction (update phone, consume challenge, invalidate Telegram binding with audit, revoke other sessions) | none |
| 8 | Phone-change dialog (two steps, `OtpField`, drawer below `lg`, admin Telegram notice) | 6, 7 |
| 9 | Addresses data and API: migration `CHECK`, cap, auto-default, default swap, five endpoints, shared Zod schema, factories | none |
| 10 | `AddressFormDialog` and the Addresses page (radio rows, Edit, Remove confirmation, empty state) | 3, 9 |
| 11 | Wallet read API (`GET /me/wallet`, `/transactions`), lazy-account semantics, wallet, ledger and intent factories | none |
| 12 | Wallet page: balance card, history with Show more, Pending payments section (read-only), empty, loading and error states | 3, 11 |
| 13 | Payment foundations: migration `payment_intents.locale`, `PaymentProvider` port, scripted mock adapter, provider selection and production validation, env placeholders | none |
| 14 | Zarinpal adapter (Rial path, request and verify, code mapping, 10 s timeout, redaction) with port contract tests and a gated sandbox smoke test | 13 |
| 15 | Top-up create and continue-payment endpoints: limits, caps, deadline arithmetic, local supersession, initiation-failure handling | 11, 13 |
| 16 | Callback, verification and settlement: one verify per callback, outcome mapping, late, stale and `NOK` rules, reconciliation cases, ledger credit with idempotency key, result endpoint and redirect | 15 |
| 17 | `expireDueIntents()` service, lazy call sites and the one-minute worker tick (ADR-0027) | 15 |
| 18 | Top-up UI: Add balance dialog, Continue payment on pending rows, return result message, the dev-only mock gateway page | 12, 15, 16 |
| 19 | Favorites items API (`GET /me/favorites/items`, keyset cursor, states) | none |
| 20 | Favorites page: rows and states, optimistic Remove with heart sync, Show more, empty state | 3, 19 |
| 21 | Verification pass: e2e and axe matrix, cross-browser subset, acceptance walkthrough | all |

Slices 1, 2, 5, 7, 9, 11, 13 and 19 can start immediately and in parallel. Slices that share files do not run at the same time: 3, 4 and 6, 10, 12, 20 touch the profile shell; 15, 16, 17 touch the payment services; 14 and 16 share the provider port after slice 13 lands.

## Test plan

Layers as for the shop page: unit, component, real-PostgreSQL integration (skipped when `TEST_DATABASE_ADMIN_URL` is not set), and Playwright with axe at 1440 and 390 px in `fa` and `en`, light and dark, with a tagged `@cross-browser` subset in Firefox and WebKit. Extras specific to this effort:

- **Ownership:** every `/me/*` endpoint answers 401 to a guest and never returns or changes another user's data (IDOR tests with two users), and sends `private, no-store`.
- **Money and concurrency:** a verified callback credits exactly once even when delivered twice or concurrently; parallel `POST` top-ups at the cap; duplicate `101`; amount mismatch; stale, `NOK`, late and crash-window cases; deadline arithmetic at 0 to 3 redirects; balance counters equal the ledger; cursor pages stay stable while credits arrive.
- **Port contract tests** run against both adapters (initiation, callback parsing, success, failed, unknown, unsupported, amount mismatch, duplicate callbacks, reference reuse); Zarinpal HTTP is mocked in CI. The real sandbox smoke test is gated by an env flag and never runs in CI by default. The mock gateway page drives the e2e top-up flows.
- **Auth:** phone-change limits share the sign-in buckets; the request step answers identically for registered and unregistered numbers; an in-use number is rejected only at verify; other sessions are revoked and the current one kept; admin Telegram binding is invalidated with an audit event; a race on the unique phone index.
- **Addresses:** cap under concurrent creates, concurrent default swaps, first-address auto-default, delete-default leaves none, Persian-digit postal code and phone normalization, mobile-only recipient phone, snapshot immutability after edit and remove.
- **UI:** RTL and LTR for every section, dialog above `lg` and drawer below, the pill carousel scrolls by touch and keeps the active pill in view, focus return after dialogs, optimistic remove rollback, loading, empty and error states, `fa` Persian digits and Jalali dates, axe with zero violations.
- **Acceptance walkthrough (slice 21):** sign in, set names, change phone with the mock SMS, add two addresses and change the default, top up through the mock gateway and see the credit and history, leave one top-up pending and continue it, favorite two perfumes, archive one in the test and see "No longer listed", remove one, and sign out from the footer on a phone-width screen.

## Open items (not blocking the build)

Owner sign-off of Persian copy and the inferred caps; the Zarinpal merchant account and the pre-launch checklist; the Orders effort (page, order numbers as links, the redirect arithmetic for orders, order expiry through the shared tick); whether to adopt the product dialog from the Favorites page later; an SMS to the old number on a phone change (needs a notification event and template).
