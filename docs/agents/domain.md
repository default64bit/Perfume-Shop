# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase.

This repo is single-context, but doesn't use a root `GLOSSARY.md` — it already has its own equivalents:

## Before exploring, read these

- **`CONTEXT.md`** at the repo root: the project's glossary. It defines domain terms (people, catalog, money, delivery) and, for several terms, an `_Avoid_` list of synonyms not to drift into.
- **`.specs/decision-log.md`** at the repo root: confirmed product decisions. Per `AGENTS.md`, this ranks above a stale spec sentence when the two conflict.
- **`docs/adr/`**: accepted architecture decision records for technical choices (e.g. layered architecture, payment provider abstraction, notification delivery). Read ADRs that touch the area you're about to work in.
- **`docs/architecture.md`**: companion to the ADRs; shows the target repository layout and dependency rules. If it disagrees with an ADR, the ADR wins — `docs/architecture.md` is the one that gets fixed, not the ADR.

If any of these files don't exist, **proceed silently**. Don't flag their absence; don't suggest creating them upfront.

## File structure

Domain docs live at:

```
/
├── CONTEXT.md                 ← glossary (terms + _Avoid_ lists)
├── .specs/
│   ├── constitution.md        ← security requirements & core engineering principles
│   ├── decision-log.md        ← confirmed product decisions
│   └── <feature>/spec.md      ← feature specs
└── docs/
    ├── adr/                   ← accepted technical ADRs
    └── architecture.md        ← repository layout + dependency rules (below)
```

There is no multi-context split (no per-package `GLOSSARY.md`/`docs/adr/`): `pnpm-workspace.yaml` here only configures dependency build-script approvals, not a real workspace of packages.

The full application layout, maintained canonically in `docs/architecture.md` (re-check there for the current version rather than trusting this copy if it looks stale):

```
.
├─ .github/                       # CI workflows, CODEOWNERS, PR template (ADR-0020)
├─ app/                           # client / universal code (ADR-0002)
│  ├─ assets/css/tailwind.css    # Tailwind v4 + design tokens (nuxt.config.ts)
│  ├─ components/
│  │  ├─ ui/                      # shadcn-vue primitives; default admin appearance
│  │  ├─ design-system/           # Figma-aligned storefront wrappers/controls
│  │  ├─ admin/                   # admin-specific compositions from ui/ primitives
│  │  └─ shop/                    # storefront/domain compositions
│  ├─ composables/<feature>/      # e.g. product/useProducts.ts
│  ├─ layouts/, middleware/, pages/, plugins/, stores/ (Pinia, ADR-0011), utils/
├─ server/                        # Nitro backend (ADR-0005)
│  ├─ api/v1/<resource>/          # index.get.ts, [id].patch.ts ...
│  ├─ services/                   # <feature>.service.ts — business rules
│  ├─ repositories/               # <feature>.repository.ts — DB access only
│  ├─ database/                   # schema/, migrations/, client.ts, seed.ts
│  ├─ middleware/, plugins/, utils/
├─ shared/                        # isomorphic, no Node/DOM APIs
│  ├─ schemas/                    # zod schemas per feature
│  ├─ types/, utils/
├─ tests/                         # unit/<feature>/, integration/<feature>/, e2e/, factories/
├─ docs/                          # adr/, architecture.md
├─ public/
├─ layers/                        # optional, only when domains split (ADR-0003)
└─ (.env.example, Dockerfile, drizzle.config.ts, nuxt.config.ts, package.json, …)
```

Dependency rules (enforced by ESLint `no-restricted-imports`, ADR-0018):

```
app/ pages, components, composables  ──►  shared/
server/api ──► server/services ──► server/repositories ──► server/database
server/*   ──►  shared/
shared/    ──►  (nothing in the repo)
```

`app/` never imports `server/`, and `server/` never imports `app/`. Handlers never touch the database directly; repositories never contain business rules.

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in `CONTEXT.md`. Don't drift to a synonym its `_Avoid_` list explicitly calls out (e.g. "Bottle" not "SKU"/"variant"; "Logged-in user" not "customer"/"buyer").

If the concept you need isn't in `CONTEXT.md` yet, that's a signal: either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `/domain-modeling`).

## Flag conflicts

If your output contradicts a confirmed entry in `.specs/decision-log.md` or an accepted ADR under `docs/adr/`, surface it explicitly rather than silently overriding — per `AGENTS.md`'s conflict-resolution order, update the decision log/spec before implementation instead of guessing.

> _Contradicts ADR-0021 (provider-agnostic payment interface), but worth reopening because…_
