# Architecture overview

Companion to the ADRs in `docs/adr/`. This file shows the target repository layout and the dependency rules. If this file and an ADR disagree, the ADR wins; fix this file.

## Repository layout

```
.
├─ .github/
│  ├─ workflows/ci.yml            # ADR-0020
│  ├─ workflows/release.yml
│  ├─ CODEOWNERS
│  ├─ dependabot.yml (or renovate.json)
│  └─ pull_request_template.md
├─ app/                           # client / universal code (ADR-0002)
│  ├─ app.vue
│  ├─ error.vue
│  ├─ assets/css/tailwind.css    # Tailwind v4 + design tokens (nuxt.config.ts)
│  ├─ components/
│  │  ├─ ui/                      # shadcn-vue primitives; default admin appearance
│  │  ├─ design-system/           # Figma-aligned storefront wrappers/controls
│  │  ├─ admin/                   # admin-specific compositions from ui/ primitives
│  │  └─ shop/                    # storefront/domain compositions
│  ├─ composables/<feature>/      # e.g. product/useProducts.ts
│  ├─ layouts/
│  ├─ middleware/                 # UX-only route guards
│  ├─ pages/
│  ├─ plugins/
│  ├─ stores/                     # Pinia, only if needed (ADR-0011)
│  └─ utils/
├─ server/                        # Nitro backend (ADR-0005)
│  ├─ api/v1/<resource>/          # index.get.ts, [id].patch.ts ...
│  ├─ services/                   # <feature>.service.ts
│  ├─ repositories/               # <feature>.repository.ts
│  ├─ database/
│  │  ├─ schema/                  # one file per feature + index.ts
│  │  ├─ migrations/              # generated SQL, committed
│  │  ├─ client.ts                # pool + drizzle instance
│  │  └─ seed.ts
│  ├─ middleware/                 # request id, auth context
│  ├─ plugins/                    # validate-env, error handler
│  └─ utils/                      # auth helpers, domain errors
├─ shared/                        # isomorphic, no Node/DOM APIs
│  ├─ schemas/                    # zod schemas per feature
│  ├─ types/
│  └─ utils/
├─ tests/
│  ├─ unit/<feature>/
│  ├─ integration/<feature>/
│  ├─ e2e/
│  └─ factories/
├─ docs/
│  ├─ adr/
│  └─ architecture.md
├─ public/
├─ layers/                        # optional, only when domains split (ADR-0003)
├─ .editorconfig
├─ .env.example
├─ .gitattributes
├─ .gitignore
├─ .nvmrc
├─ CHANGELOG.md
├─ CONTRIBUTING.md
├─ Dockerfile
├─ README.md
├─ commitlint.config.ts
├─ drizzle.config.ts
├─ eslint.config.mjs
├─ lefthook.yml
├─ nuxt.config.ts
├─ package.json
├─ playwright.config.ts
├─ pnpm-lock.yaml
├─ tsconfig.json
└─ vitest.config.ts
```

## Product specifications

- Commercial configuration and checkout setup gates are specified in `.specs/shop-settings/spec.md`. Delivery pricing is runtime admin configuration, not a hardcoded application default.
- Catalog/product/cart/review behavior is defined in the corresponding feature specs under `.specs/`.
- Public About/FAQ/policy/contact behavior is defined in `.specs/shop-content/spec.md` and `.specs/landing/spec.md`; customer SMS, admin inbox, and Telegram Bot behavior is defined in `.specs/notifications/spec.md`.

## UI and design-system boundaries

- `app/assets/css/tailwind.css` is the Tailwind CSS v4 entry configured by Nuxt. CSS-first
  `@theme` / `@theme inline` mappings and CSS variables are the canonical theme mechanism.
- `components/ui/` preserves shadcn-vue's default visual contract for admin use.
- `components/design-system/` composes those primitives into Figma-aligned storefront
  components; `components/shop/` holds domain-specific storefront compositions and
  `components/admin/` holds admin-specific compositions.
- Storefront Figma tokens are namespaced separately from default shadcn semantic variables.
  Both surfaces support light/dark modes, and overlay/portal content follows the active
  surface. See ADR-0012 and `.specs/design-system/` for acceptance criteria.
- Do not introduce a showcase or Storybook in v1. The component/token inventory is
  `.specs/design-system/component-inventory.md` and must be populated from live Figma MCP.

## Dependency rules

```
app/ pages, components, composables  ──►  shared/
server/api ──► server/services ──► server/repositories ──► server/database
server/*   ──►  shared/
shared/    ──►  (nothing in the repo)
```

- `app/` never imports `server/`, and `server/` never imports `app/`.
- Handlers never touch the database directly; repositories never contain business rules.
- These rules are enforced by ESLint `no-restricted-imports` (ADR-0018).

## API deployment boundary

The v1 browser-facing API is implemented directly by Nuxt Nitro under `server/api/v1/` and is available on the shop's origin. The client uses same-origin `/api/v1/...` URLs. A separate upstream proxy/backend is not required for v1; adding one requires an explicit architecture decision and must not expose the upstream base URL or credentials to the browser.

`package.json` is the dependency source of truth. If an accepted spec requires a package not yet declared there, add it intentionally with a compatible version and update the lockfile before importing it. Do not silently use an undeclared package.

## Request flow (example: create product)

1. The page submits a form validated by `shared/schemas/product.ts`.
2. A feature composable's Vue Query `useMutation` uses a typed same-origin transport (`$fetch('/api/v1/products', { method: 'POST', body: input })`) and owns pending/error/success behavior. Pages and components do not call `$fetch` directly.
3. The Nitro handler in `server/api/v1/products/index.post.ts` validates the body with the shared schema, enforces authorization, and calls `productService.create(user, input)`.
4. The service checks business rules, opens a transaction if needed, and calls `productRepository.insert(...)`.
5. The service maps the row to a response type; the handler returns status 201.
6. Domain errors are mapped to the standard error body (ADR-0015), and the composable invalidates affected Vue Query keys.

## Suggested adoption order

1. Repo foundations: ADR-0019 (Node, pnpm), ADR-0018 (lint, hooks, git workflow), `.env.example`.
2. Structure: ADR-0002, 0003, 0005, with the empty folders above.
3. Data: ADR-0006, 0007, 0008.
4. Cross-cutting: ADR-0014, 0015, 0016, 0010.
5. Quality and delivery: ADR-0017, 0020.
6. UI and rendering: ADR-0012, 0013.

## Migrating the current setup

The current Drizzle setup uses `server/utils/db.ts` with an auto-imported `useDb()`. To follow ADR-0005 and ADR-0006, move the pool and drizzle instance to `server/database/client.ts`, export `db`, and import it explicitly in repositories only. The schema is now split into `server/database/schema/` (one module per feature, `index.ts` re-exports) and `drizzle.config.ts` points at `./server/database/schema/index.ts`; the client move to `server/database/client.ts` is still pending.


## Wallet, discounts, and payments

The canonical wallet, discount, and payment contracts are `.specs/wallet/spec.md`, `.specs/discounts/spec.md`, and `.specs/payments/spec.md`, with the domain vocabulary in `CONTEXT.md`. All provider integrations must conform to ADR-0021. Order/payment settlement, wallet holds/ledger entries, and discount reservations must be concurrency-safe and idempotent. Do not duplicate business rules in route handlers.


## Administrative audit trail

The v1 administrative audit contract is defined in `.specs/audit-log/spec.md` and authorization details in `.specs/admin-accounts/spec.md`. Administrative mutations and designated sensitive reads are auditable and append-only; audit payloads must not contain secrets or full refund destinations.

## Local tooling and production topology

Use Node 24 LTS and repository-pinned pnpm 12.14.0. `justfile` is the supported command surface. The approved Compose topology is Nuxt web + separate PostgreSQL outbox worker + PostgreSQL + RustFS, with one-shot ops jobs for migration, versioned seed, and bucket bootstrap. V1 deployment target is a Linux VPS; see `docs/architecture/local-development-deployment.md` for idempotency, deployment order and safety controls.

The database workflow creates a DB only if missing, applies committed migrations only, runs versioned/idempotent seeds only when due, and performs Nuxt type preparation/typechecking. Drizzle schema types are inferred from schema definitions; do not create a fake generated client step. `drizzle-kit push` remains local prototype-only.

Self-hosted GlitchTip is approved and deployed through Compose, with Sentry-compatible client/server error capture and structured redacted JSON logs. The SMS provider is intentionally deferred, with a provider-agnostic adapter contract and a production go-live gate until a real provider is selected/configured. Caddy fronts the shop, public media, and GlitchTip over Let’s Encrypt HTTPS with persistent certificate storage. An external backup destination is optional and must not block runtime or CI; until configured and restore-tested, backup targets are not claimed as active. The package manifest has been updated, but its install/lockfile and runtime checks remain unverified because the handoff lacks the full source tree and pnpm-lock.yaml.


## Current operational choices

The selected v1 monitoring approach is self-hosted GlitchTip (Option A) with `@sentry/nuxt`, structured JSON logs, redaction and health checks. No Prometheus/Grafana service is required. Caddy is the public reverse proxy with Let’s Encrypt automatic HTTPS and persistent certificate data. Off-host backups are approved but deliberately optional until an S3-compatible destination is configured; missing configuration produces a warning and never blocks CI, app operation or deployment. The initial FAQ list is empty and FAQ rows are never seeded.


## Localization

Feature-level locale routing and formatting requirements are defined in `.specs/localization/spec.md`; the default locale is Persian and English uses `/en/` routes.
