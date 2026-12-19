# Architecture Decision Records (ADRs)

An ADR captures one architecturally significant decision: the context, the choice, and the consequences. They are short, immutable once accepted, and live in the repo next to the code.

## How we use them

- One decision per file, numbered sequentially: `NNNN-short-title.md`.
- Copy `0000-template.md` to start a new one. Open it as a PR so the team reviews the decision, not just the code.
- Status flow: `Proposed` → `Accepted` → (`Deprecated` | `Superseded by ADR-NNNN`).
- Never edit an accepted ADR's decision. Write a new ADR that supersedes it and link both ways.
- Write an ADR when a choice is expensive to reverse, affects more than one area, or a new teammate would ask “why did we do it this way?”.

## Index

|    # | Title                                                      | Status                 |
| ---: | ---------------------------------------------------------- | ---------------------- |
| 0001 | Record architecture decisions                              | Accepted               |
| 0002 | Nuxt 4 with the `app/`, `server/`, `shared/` layout        | Accepted               |
| 0003 | Feature-oriented organization                              | Accepted               |
| 0004 | Strict TypeScript and end-to-end types                     | Accepted               |
| 0005 | Layered server architecture                                | Accepted               |
| 0006 | PostgreSQL with Drizzle ORM                                | Accepted               |
| 0007 | Database migration workflow                                | Accepted               |
| 0008 | Schema validation at every boundary                        | Accepted               |
| 0009 | API design conventions                                     | Accepted               |
| 0010 | Authentication and authorization                           | Accepted               |
| 0011 | Data fetching and state management                         | Accepted               |
| 0012 | UI architecture with Tailwind CSS v4 and shadcn-vue        | Accepted               |
| 0013 | Rendering strategy with route rules                        | Superseded by ADR-0023 |
| 0014 | Configuration and secrets                                  | Accepted               |
| 0015 | Error handling, logging, observability                     | Accepted               |
| 0016 | Security baseline                                          | Accepted               |
| 0017 | Testing strategy                                           | Accepted               |
| 0018 | Code quality tooling and git workflow                      | Accepted               |
| 0019 | Runtime, package manager, dependencies                     | Accepted               |
| 0020 | CI/CD and deployment                                       | Accepted               |
| 0021 | Provider-agnostic payment gateway interface                | Accepted               |
| 0022 | Durable notification delivery with Telegram admin alerts   | Accepted               |
| 0023 | Rendering: shared-cached SEO pages, uncached private pages | Accepted               |
| 0024 | Surface and theme scoping (supplements 0012)               | Accepted               |
| 0025 | CSP for shared-cached pages (supplements 0016)             | Accepted               |
| 0026 | CSRF protection by request-origin checks (amends 0016)     | Accepted               |
| 0027 | Payment-intent expiry: lazy and on a worker tick           | Accepted               |
| 0028 | Rich-text editor, server sanitizer and link policy (supplements 0016, 0025) | Accepted |
| 0029 | Catalog import is synchronous, stateless and committed one record at a time | Accepted |
| 0030 | Admin analytics are computed live with a short in-process cache; no rollups in v1 | Accepted |
| 0031 | Admin charts use Chart.js + vue-chartjs in three chart styles; no CSP exception | Accepted |
| 0032 | Admin reordering uses Atlassian Pragmatic drag and drop with a Move menu | Accepted |
| 0033 | Admin list card view is a presentation-only switch held in page memory | Accepted |
| 0034 | Admin PWA per locale, browser Web Push as a channel, and a polled live inbox | Accepted |
| 0035 | Blog rich-text storage as validated ProseMirror JSON AST with native Vue rendering (supplements 0028) | Accepted |

All ADRs 0001–0035 are Accepted except ADR-0013, which ADR-0023 supersedes. ADR-0010 carries a dated amendment section (session read, lifecycle, cookie `Secure`). ADR-0003 is reconciled with ADR-0012: feature-oriented organization coexists with the dedicated `components/ui/`, `components/design-system/`, `components/shop/`, and `components/admin/` folders. ADR-0015 records GlitchTip as the selected self-hosted monitoring stack; ADR-0020 records Caddy/Let’s Encrypt and explicitly non-blocking optional external backups. Future changes to accepted decisions must be made by a new superseding ADR.

## Implementation references

- Local/dev/production orchestration and migration/seed idempotency: `docs/architecture/local-development-deployment.md` and ADR-0007/0019/0020.
- Domain data model and transition contracts are under `docs/architecture/` and MUST be reviewed before database/payment tickets.
