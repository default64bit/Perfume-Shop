# Coding-agent instructions — perfume shop

These instructions apply to every coding agent working in this repository.

## Agent skills

### Issue tracker

Issues live as GitHub Issues on `default64bit/Perfume-Shop`; use the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

Default canonical labels (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`). See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `CONTEXT.md` (glossary), `.specs/decision-log.md` (confirmed product decisions), and `docs/adr/` (accepted technical ADRs). See `docs/agents/domain.md`.

## Before touching code

Read the following, in this order:

1. `AGENTS.md`
2. `.specs/constitution.md`
3. `.specs/decision-log.md`
4. `CONTEXT.md`
5. The feature specs for the change under `.specs/<feature>/spec.md`
6. For UI work, read `.specs/design-system/spec.md`, `component-architecture.md`,
   `token-implementation.md`, and `component-inventory.md`
7. Relevant decisions under `docs/adr/` and `docs/architecture.md`
8. Relevant Figma frames/components through the configured Figma MCP

The current release target is **v1**, and all features currently present in `.specs/*/spec.md` are in v1 scope.

## Authority and conflict resolution

Use this precedence:

1. Security requirements and core engineering principles in `.specs/constitution.md`.
2. Confirmed product decisions in `.specs/decision-log.md` and explicit requirements in the relevant feature spec. If a confirmed decision and a stale spec sentence conflict, correct the spec before implementation.
3. Relevant ADRs for accepted technical choices.
4. `CONTEXT.md` for domain terminology.
5. Figma for storefront visual style and visual interaction treatment only.
6. Existing code as evidence of current behavior, not as authority when it conflicts with specs.
7. For theme ownership, follow Principle VI and accepted ADR-0012; admin shadcn defaults
   must not be globally replaced by storefront Figma tokens.

Do not silently resolve contradictions by choosing whichever source is easiest to implement. Update the specs/decision log or raise the smallest question that unblocks the work.

## Figma: follow the style, complete the gaps

Figma is actively evolving. Its frames may be incomplete, absent for some required screens/states, or inconsistent with written specs.

- Use Figma as the guide for the shop's visual language: color, typography, spacing, component shape, borders, elevation, imagery, density, responsive composition, icons, and interaction appearance.
- Written specs govern functionality: routes, business rules, calculations, permissions, validation, error behavior, and acceptance criteria. Never change product behavior to match a mockup.
- Missing Figma frames do **not** mean a feature is optional. Implement every behavior required by the relevant spec.
- To design a missing page/state, inspect the closest Figma frame and reusable component, then reuse its tokens and patterns. Do not introduce a new design language when the existing system has a suitable pattern.
- Complete relevant loading, empty, validation, disabled, success, failure, confirmation, and mobile/responsive states, even if not separately drawn.
- Support Persian RTL and English LTR according to the configured locale.
- Storefront product grids use infinite scrolling in batches of 24 with accessible loading, retry, and end-of-results states. Catalog search/filter/sort state must be reflected in URL query parameters.
- Admin data tables use explicit Previous and Next pagination controls with a default page size of 20 rows. Do not add a page-size selector in v1 unless a feature spec explicitly requires one. The FAQ management table/list is the explicit exception: it shows all FAQ entries without pagination and supports drag-and-drop ordering. Do not substitute infinite scrolling in admin tables unless a feature spec explicitly says otherwise.
- Preserve shadcn-vue/Reka UI keyboard and accessibility behavior while restyling.
- If visual style or layout is genuinely ambiguous, choose the most consistent low-surprise pattern and record the assumption. If business behavior is ambiguous, do not guess: record it in `.specs/decision-log.md` and ask a targeted question.
- Record material mockup/spec conflicts and how they were resolved in the handoff/decision log.

## UI theme and component boundaries

The application has separate admin and storefront visual systems. Do not treat the Figma
storefront theme as a global replacement for shadcn-vue:

- **Admin:** use `components/ui/` shadcn-vue primitives directly wherever possible and
  preserve their default shadcn visual token contract, including its light/dark behavior.
- **Storefront:** use Figma-aligned wrappers/components from `components/design-system/`
  and domain compositions from `components/shop/`; use Figma light/dark tokens.
- **Admin compositions:** put reusable admin-specific compositions in `components/admin/`
  and build them from `components/ui/` primitives.
- Use the configured Figma MCP to inspect live variables/modes, text styles, components,
  properties, and frames before implementing design-system work. Populate and maintain
  `.specs/design-system/component-inventory.md`; do not fabricate Figma details.
- The canonical Tailwind v4 stylesheet is `app/assets/css/tailwind.css` (configured by
  `nuxt.config.ts`). Use CSS-first `@theme`/`@theme inline` mappings. Do not add a parallel
  legacy Tailwind config for the same tokens. Define canonical values once as CSS variables;
  Tailwind mappings should reference those variables.
- Keep storefront tokens in a distinct namespace. Do not overwrite default shadcn variables
  to brand the storefront. Ensure the chosen surface/mode scope reaches portal/teleport
  content such as dialogs, menus, selects, and popovers.
- Compose new visual components from existing primitives; do not copy primitive interaction
  logic. Preserve props, slots, events, focus/keyboard behavior, ARIA semantics, and disabled
  state. Use existing variant/class-merging conventions for repeated styling.
- Avoid hardcoded hex colors and arbitrary one-off styles when a shared token or variant can
  express the visual requirement. Do not create a showcase or Storybook for v1.
- Complete missing frames/states from the closest Figma/code pattern, while preserving
  written behavior. Record inferred tokens and material visual assumptions in the inventory
  or handoff. If a business rule is missing, ask rather than infer it from Figma.

## Spec-first implementation loop

Use a spec-first workflow inspired by Matt Pocock's spec-driven practice; the repository's actual source of truth is `.specs/`. Do not assume an OpenSpec CLI or standard OpenSpec directory structure exists.

1. **Understand.** Summarize the user outcome and read relevant requirements, decisions, glossary, architecture, and Figma.
2. **Find gaps.** Identify unclear words, missing preconditions, state transitions, validation, permissions, data invariants, failure paths, dependencies, and acceptance criteria.
3. **Resolve.** For business ambiguity, propose a default and ask the product owner. Mark proposals as unconfirmed until approved. Don't block unrelated specified work.
4. **Specify.** Requirements describe observable outcomes, not just implementation tasks. Write scenarios using `GIVEN / WHEN / THEN` where a precondition is meaningful. Cover normal path and relevant boundary/failure conditions.
5. **Model.** Before database-backed work, specify entities, columns, relationships, indexes, uniqueness, nullability, money units, ownership, and transactional invariants. Define input/output schemas at API boundaries.
6. **Plan.** Break work into small implementation tasks and tests. Include a constitution check and list assumptions/dependencies.
7. **Implement.** Make only changes needed by the accepted spec. Reuse shared patterns; avoid speculative frameworks and unrelated refactors.
8. **Verify.** Add tests for acceptance criteria. For payment changes, test concurrency and callback idempotency. Then check only what the change can affect:
   - `pnpm typecheck`, and `pnpm exec eslint` on the changed files.
   - Vitest: the test files you added or changed, plus `pnpm exec vitest related --run <changed source files>`.
   - Playwright: only the specs for the touched pages or flows (`pnpm exec playwright test tests/e2e/<feature>*.spec.ts`), and only when UI or API behavior changed.
   - Do not run the whole Vitest or Playwright suite for an ordinary task or slice; CI runs everything on every pull request. Run full suites only in an effort's final verification pass or when the change is cross-cutting (migrations or `server/database/`, auth/session, shared schemas or utilities, Nuxt/Vitest/Playwright config, dependencies). This overrides the vendored `implement` skill's "full test suite once at the end".
9. **Report.** Summarize changed files, requirements satisfied, tests run/results, unresolved issues, Figma frames used, and any intentional deviation.

## Technical constraints

- TypeScript throughout; PostgreSQL + Drizzle ORM; Zod validation at server boundaries; Vue Query for API-backed server state; Nuxt/Nitro for the v1 API; same-origin `/api/v1/...` browser requests.
- Do not use Prisma.
- Do not call `$fetch` directly from a page/component for application data; use feature composables with Vue Query. `$fetch` may be the transport inside a query or mutation function.
- Do not mirror remote API cache data into Pinia. Use Pinia for shared client-owned state when appropriate.
- All database access belongs in repositories; business rules belong in services; route handlers validate/authenticate/authorize and translate results/errors.
- Never trust client-provided prices, totals, payment statuses, permissions, or wallet balances.
- Account deletion is out of scope for all actors in v1: do not add hard-delete/soft-delete APIs or a `delete-users` permission. Non-default accounts may be disabled; the default admin cannot be disabled or demoted.
- For Zarinpal, a new user-initiated redirect supersedes the previous authority; only the latest authority may settle. Limit to three redirects per order/top-up, each extending its deadline by 10 minutes; never add automatic verification retries or payment polling.
- A pending order cancellation/expiry releases active wallet holds and unconsumed discount reservations even if a provider result remains unknown. Keep the reconciliation case separate; do not hold funds for the admin queue or auto-fulfill late success.
- Fully wallet-funded orders settle atomically without a gateway redirect.
- `fa` displays Persian digits/Jalali dates/`تومان`; `en` displays Western digits/Gregorian dates/`Toman`; persisted timestamps are UTC and money is integer Toman.
- Cart is one browser-local cart, shared across sign-in/sign-out in that browser, expires seven days after its most recent save, is not stored server-side, and has one line per perfume-size pair with quantity 1–5. Quantity must be validated at checkout.
- Payment v1 permits at most three shopper-initiated gateway redirects per order, extends the server-side deadline by 10 minutes for each new redirect, and forbids automatic provider verification retries or payment-status polling. An unknown result is resolved through audited manual reconciliation using authoritative provider evidence.
- V1 serves Iran only. Use integer Toman values internally and in stored calculations; convert currency units only inside the relevant provider adapter, according to the payment spec.
- Fulfillment is manual in v1; do not introduce a shipping-provider integration without an approved spec change. Optional gift wrapping is paid, admin-configured, added to the order total when selected, and snapshotted at order creation.
- Never introduce stock quantity tracking, inventory reservations, or stock movement records. Product purchase availability, if enabled, is a separate catalog rule.
- Payment callbacks and settlement must be idempotent and concurrency-safe. A failed individual gateway attempt does not by itself fail/cancel an order.
- Wallet holds are not inventory reservations. Never introduce stock tracking: the inventory spec intentionally defines unlimited supply.
- Do not import a package that is not declared in `package.json`. If an explicit spec requires a missing package, add it intentionally and update the lockfile in the same change, or revise the spec/decision with approval.
- Do not expose credentials/card data to the browser or logs. Do not accept/store full payment card details.

## Acceptance criteria and tests

Acceptance criteria must be testable and user-observable. Avoid criteria such as “the feature works” or “implement endpoint X” without describing the expected outcome.

For each change, cover as applicable:

- success path and boundary values;
- missing/invalid input and server-side validation;
- guest versus authenticated behavior and permission denial;
- loading, empty, success, and error UI states;
- retries, duplicate submissions, idempotency, and concurrency for payments/orders;
- RTL and LTR rendering for UI changes;
- a missing or conflicting Figma frame and the pattern used to complete it;
- the admin/storefront theme boundary, token mapping, and component-composition rules for UI work.

## Required handoff format

At the end of a task, report:

- **Spec(s):** paths and requirements addressed.
- **Implementation:** key files/changes and the reason for each.
- **Design:** Figma frames/components consulted, or how missing designs were completed.
- **Verification:** commands run and their results; say explicitly when tests were not run.
- **Open decisions:** unresolved product questions and any assumptions not yet approved.

## Confirmed cart, discount, wallet, and payment rules

- Cart data is one browser-local basket, independent of authentication, saved for seven days after last save. Do not add account namespaces, server-side cart persistence, cart merge, or cross-device sync. The current browser cart remains the same across sign-in/sign-out/account changes; only an authenticated checkout owner owns the resulting order. Each perfume-size pair is one line with integer quantity 1–5; same-line add increments up to 5 and quantity 1 uses a trash/remove decrement control.
- Discount-code behavior is defined in `.specs/discounts/spec.md`; do not reimplement a different formula or redemption lifecycle inside orders/payment handlers.
- Wallet balances distinguish posted, held, and available-to-spend amounts. Holds, order settlement, ledger movements, and discount reservations must use transaction-safe idempotent transitions.
- All payment-provider calls go through the accepted `PaymentProvider` abstraction in ADR-0021. V1 supports Zarinpal and standard Zibal IPG with one gateway active for new payments. The first recorded attempt fixes its gateway across switches and rollbacks. Only a server-verified, reference/amount-matched normalized success can settle payment automatically. Do not add automatic polling/retry loops. A merchant-confirmed late top-up may receive one audited wallet credit; a gateway payment confirmed as received for an expired/cancelled order must be returned manually for the actual gateway-received amount, without reopening/fulfilling the order.
- Full refunds only in v1. Wallet refunds are posted once; bank card/IBAN transfers are performed manually outside the app and recorded by an authorized admin. Never log sensitive refund destinations or collect CVV/card-authentication data.
- If cart/payout/payment requirements conflict, `.specs/decision-log.md` identifies the remaining blocker. Do not infer a resolution from old prose; ask before implementing affected work.

## Content and notifications

- Read `.specs/shop-content/spec.md` and `.specs/notifications/spec.md` before changing public content or notification behavior. The public Contact page, its message form and the stored contact messages are **in v1 scope** (the product owner approved the contact form on 2026-10-26); they are specified in `.specs/contact-page/spec.md`, `.specs/about-page/spec.md` and `.specs/admin-shop-content/spec.md`, and the Contact message must follow the rules there: no CAPTCHA or third-party service, no message text, name or phone in logs, audit records, notification payloads or Telegram, and retention purge of personal details.
- The homepage's layout/section order is fixed. Do not build a general page builder. The product slider automatically lists newest published perfumes; no admin slider selection/order UI exists. Only the explicitly specified content and FAQ ordering are admin-controlled.
- The editorial **Blog** (`.specs/blog/spec.md`, `.specs/admin-blog/spec.md`, ADR-0035) is in v1 scope under Merchandising › Blog (`manage-blog` permission). Articles use one shared ASCII slug, one flat **Blog category**, one shared cover image (`purpose = 'blog'`, 1600 px cap), and independent Persian/English publishing (`draft` ↔ `published`). Blog bodies are stored as strict Zod-validated ProseMirror JSON (`jsonb`, `422 unsupported_content`, zero `v-html`, `xssValidator: false` on `/api/v1/admin/blog/**`) and rendered via native Vue components with live `perfumeCards()` inline cards; About and Policy pages stay unchanged on ADR-0028. Blog pages use bounded `ownCache` LRU evicted on every admin blog mutation, manual `BlogPosting` + `BreadcrumbList` JSON-LD, 60 s sitemap TTL, open `robots.txt` (`blockAiBots: false`, `disallowNonIndexableRoutes: false`, crawlable by `Googlebot` and `OAI-SearchBot`, never listing `/admin`), and env vars `NUXT_PUBLIC_GOOGLE_SITE_VERIFICATION` / `NUXT_PUBLIC_BING_SITE_VERIFICATION`.
- FAQ uses a non-paginated admin list/table with drag-and-drop ordering; new entries append to the end and become public immediately after a valid bilingual save. V1 has no FAQ draft/hidden/publish states. The FAQ list starts empty; database seed scripts MUST NOT create FAQ rows. Admins may add/edit/reorder/delete all entries. The app MUST NOT enforce mandatory topic coverage. If no entries exist, omit the public FAQ section entirely. About/policy bodies use sanitized constrained rich text; FAQ answers use plain/simple text.
- Never render an unconfigured phone, email, physical address, business hour, messaging link, social link, postal tracking code, or tracking URL as a placeholder or invented value.
- Customer order SMS is distinct from authentication OTP and always goes to the purchaser's verified account phone, not the delivery recipient phone.
- SMS callers depend only on the stable provider-agnostic `SmsProvider` interface. An external vendor adapter may map semantic event + locale to provider-managed template IDs and pass no more than three token values; a future in-house adapter may render approved localized message content behind the same interface. Do not build an admin UI for template copy. The production vendor is Kavenegar (`.specs/notifications/spec.md`). Production configuration must validate the selected real adapter and its required event/locale mappings/capabilities. The active OTP challenge may store its five-digit code in plaintext for the short v1 lifetime only. Never log it or include it in audit records, telemetry, notification outbox/payloads, or client-readable state; clear it after consume, expiry, or invalidation.
- Admin inbox read/unread state is per admin; a read action never resolves the linked task or alters another admin's unread state.
- Product descriptions are plain text with line breaks for v1. Guest favorite intent resumes automatically after sign-in; review composition resumes but never auto-submits.
- A change to delivery fee, free-delivery threshold, or gift-wrap fee invalidates any unconsumed checkout quote built against older settings. Existing order snapshots stay immutable.
- Cancellation requests for eligible paid/processing orders cannot be withdrawn by shoppers. A pending-payment order can be directly cancelled by its owner without an admin request/review workflow; if left unsettled and uncancelled, it expires at the server deadline.
- Shoppers cannot edit/delete pending or verified reviews. Admins with `moderate-reviews` may hide verified reviews with a reason, retaining history and excluding them from public lists/averages.
- Admin alerts use the persisted in-app inbox (polled every 20 s while visible; no SSE/WebSocket), an opt-in Telegram Bot and opt-in browser Web Push per admin device (ADR-0034). A typed phone number alone is not proof of Telegram account ownership; require the verified shared-contact identity or another challenge. Never send secrets/full refund destinations or unnecessary personal data to Telegram or push payloads.
- The admin PWA is per locale (`/admin`, `/en/admin`), served behind the admin 404 gate; its service worker has no `fetch` handler and no cache. The storefront gets no manifest, service worker or push prompt.
- Transport failure (SMS, Telegram or push) must never roll back an order, payment, refund, content mutation, or other business state. Use idempotent notification events and report actual delivery/test status accurately.

## Runtime, Justfile, Compose, and database setup (required)

- Node.js major MUST be 24; pnpm MUST match the repository `packageManager` pin. Use `just` commands documented in `justfile` for repeatable multi-step operations.
- Keep one supported source for each operation: package scripts perform atomic commands, `justfile` sequences them, Docker Compose declares services, and ADR-0007/ADR-0020 define safety rules.
- `just db-prepare` must be idempotent: it may start dependencies, create a database only if missing, apply committed pending migrations, run only unapplied versioned idempotent seeds, and prepare/typecheck Nuxt/inferred Drizzle types. It must never drop/reset data or generate an unreviewed migration.
- Schema changes require `just db-generate <name>`, inspection of the SQL migration, tests, and commit. Production uses migration files; `just db-push-local` is disposable local-only and requires `APP_ENV=local` explicitly; never call Drizzle push directly against staging or production.
- Seed logic must be safe to rerun and must not overwrite admin-managed content. A completed seed version must not reinsert deleted FAQs. Deleting every FAQ hides the entire public FAQ section.
- Docker Compose deployment uses `app`, `notification-worker`, PostgreSQL, RustFS, and one-shot operational jobs. Keep the database role used at runtime separate from the Postgres cluster superuser. RustFS master/root credentials MUST NOT enter the Nuxt app container; provision and use least-privilege S3 credentials.
- Never add secrets to the repository or Docker image. `.env.example` only contains placeholders. Do not publish PostgreSQL or RustFS console/S3 endpoints to the public interface; expose the app/media through the HTTPS reverse proxy.
- The production SMS vendor is Kavenegar, behind the stable provider-agnostic `SmsProvider` contract; local and test use the mock adapter. External adapters may use provider-managed localized templates with at most three token values; a future in-house adapter may render approved localized content without changing domain services. Production config validation MUST reject a disabled/mock SMS adapter because OTP/order messages are required.
- Monitoring uses self-hosted GlitchTip in Compose plus structured redacted JSON logs, log rotation, correlation IDs and health/readiness endpoints. App startup, readiness, and CI MUST NOT depend on GlitchTip being available or DSNs being configured.
- Do not report build, test, lockfile, Compose, migrations, Figma inspection or infrastructure verification as passed unless the command/file/service was actually available and checked. The current spec handoff archive does not include all app source, so treat missing files as prerequisites to implement/verify, not proof that the full repository lacks them.

## Runtime operations and deployment invariants

- Node.js 24 LTS + repository-pinned pnpm 12 are required. Use `just` for database lifecycle, checks, deployment and common Compose operations.
- Production deploys are automatic and pull-based: the VPS polls GitHub Deployments and runs `just deploy <sha>`; credentials live only on the VPS. See `.specs/deployment/spec.md` "Automatic deployment".
- `just db-prepare` is idempotent and applies committed migrations only; it must not generate/apply unreviewed migrations or reset data. Drizzle schema types are inferred; `just db-types` prepares Nuxt types and typechecks.
- The v1 Linux VPS Compose stack includes Nuxt, the notification worker, PostgreSQL, RustFS, GlitchTip and Caddy. Caddy is the only public ingress; Let’s Encrypt uses persistent Caddy data/config volumes for automatic renewal. PostgreSQL/RustFS direct access and the GlitchTip direct port are not public.
- GlitchTip is self-hosted and Sentry-compatible. The SDK must redact PII/secrets; GlitchTip availability and missing local/test DSNs must not block application behavior or CI.
- An external backup destination is optional for initial operation. Missing backup settings must produce a warning and MUST NOT block CI, `just predeploy-check`, app startup, readiness, or deployment. Never claim backup RPO/RTO coverage active until the destination and restoration path are configured and tested.
- The initial FAQ list is empty; never seed FAQ rows. Deleting all FAQs must remain effective after restarts and deployment.

## Localization contract

All coding agents MUST follow `.specs/localization/spec.md`: Persian routes are unprefixed, English routes use `/en/`, `fa` uses Persian digits/Jalali dates/`تومان`, `en` uses Western digits/Gregorian dates/`Toman`, stored money is integer Toman, persisted timestamps are UTC, and business timezone is `Asia/Tehran`.

## Round 16 confirmed implementation invariants

- Ordinary in-app full refunds are only allowed for orders cancelled before shipment. Never implement a refund transition after `shipped`/`delivered`; post-shipment support/replacement is outside the app in v1. Late/duplicate gateway receipt returns are separate reconciliation-only exceptions.
- For an eligible mixed-source full refund, one selected destination receives the whole payable total (wallet credit OR manual external card/IBAN transfer), never a split by original source.
- Iran Post tracking uses one configurable URL prefix/template (example `https://tracking.post.ir/q=`) plus URL-encoded tracking code. Basic syntax and HTTP(S) scheme validation only; no postal API, outbound TLS/availability checks, or automated status retrieval.
- Multiple wallet top-ups can be pending/unknown independently and must be shown clearly. Each has its own payment intent, deadline, authority, and reconciliation case.
- OTP is a five-digit numeric string, with leading zeroes preserved, two-minute expiry, at most ten attempts, and server-side rate limits. The owner explicitly accepts active-challenge plaintext storage for v1; clear on consume/expiry/invalidation and never log, audit, expose to clients, or put in notification outbox/telemetry.
- SMS callers depend on the stable provider-agnostic `SmsProvider` interface. External provider templates may use at most three tokens; a future in-house adapter may render localized messages behind the same contract.
