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
│  ├─ assets/css/main.css         # Tailwind + design tokens
│  ├─ components/
│  │  ├─ ui/                      # shadcn-vue primitives (vendored)
│  │  ├─ common/                  # feature-agnostic composites
│  │  └─ <feature>/               # e.g. product/ProductCard.vue
│  ├─ composables/<feature>/      # e.g. product/useProducts.ts
│  ├─ layouts/
│  ├─ middleware/                 # UX-only route guards
│  ├─ pages/
│  ├─ plugins/
│  ├─ stores/                     # Pinia, only if needed (ADR-0011)
│  └─ utils/
├─ server/                        # Nitro backend (ADR-0005)
│  ├─ api/<resource>/             # index.get.ts, [id].patch.ts ...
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

## Request flow (example: create product)

1. Page submits a form validated by `shared/schemas/product.ts`.
2. `$fetch('/api/products', { method: 'POST' })` hits `server/api/products/index.post.ts`.
3. Handler calls `requireUser`, validates the body with the same schema, calls `productService.create(user, input)`.
4. Service checks authorization and business rules, opens a transaction if needed, calls `productRepository.insert(...)`.
5. Service maps the row to a response type and returns it; the handler returns it with status 201.
6. Errors are thrown as domain errors and mapped to the standard error body (ADR-0015).

## Suggested adoption order

1. Repo foundations: ADR-0019 (Node, pnpm), ADR-0018 (lint, hooks, git workflow), `.env.example`.
2. Structure: ADR-0002, 0003, 0005, with the empty folders above.
3. Data: ADR-0006, 0007, 0008.
4. Cross-cutting: ADR-0014, 0015, 0016, 0010.
5. Quality and delivery: ADR-0017, 0020.
6. UI and rendering: ADR-0012, 0013.

## Migrating the current setup

The current Drizzle setup uses `server/utils/db.ts` with an auto-imported `useDb()`. To follow ADR-0005 and ADR-0006, move the pool and drizzle instance to `server/database/client.ts`, export `db`, and import it explicitly in repositories only. The schema path in `drizzle.config.ts` stays `./server/database/schema.ts` until you split it into `schema/` (then point it at `./server/database/schema`).
