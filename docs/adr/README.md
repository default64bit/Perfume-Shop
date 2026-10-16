# Architecture Decision Records (ADRs)

An ADR captures one architecturally significant decision: the context, the choice, and the consequences. They are short, immutable once accepted, and live in the repo next to the code.

## How we use them

- One decision per file, numbered sequentially: `NNNN-short-title.md`.
- Copy `0000-template.md` to start a new one. Open it as a PR so the team reviews the decision, not just the code.
- Status flow: `Proposed` → `Accepted` → (`Deprecated` | `Superseded by ADR-NNNN`).
- Never edit an accepted ADR's decision. Write a new ADR that supersedes it and link both ways.
- Write an ADR when a choice is expensive to reverse, affects more than one area, or a new teammate would ask "why did we do it this way?".

## Index

| #    | Title                                                    | Status   |
| ---- | -------------------------------------------------------- | -------- |
| 0001 | Record architecture decisions                            | Proposed |
| 0002 | Nuxt 4 with the `app/`, `server/`, `shared/` layout      | Proposed |
| 0003 | Feature-oriented organization                            | Proposed |
| 0004 | Strict TypeScript and end-to-end types                   | Proposed |
| 0005 | Layered server architecture                              | Proposed |
| 0006 | PostgreSQL with Drizzle ORM                              | Accepted |
| 0007 | Database migration workflow                              | Accepted |
| 0008 | Schema validation at every boundary                      | Proposed |
| 0009 | API design conventions                                   | Proposed |
| 0010 | Authentication and authorization                         | Accepted |
| 0011 | Data fetching and state management                       | Accepted |
| 0012 | UI: Tailwind CSS v4 and shadcn-vue, isolated surfaces    | Accepted |
| 0013 | Rendering strategy with route rules                      | Accepted |
| 0014 | Configuration and secrets                                | Accepted |
| 0015 | Error handling, logging, observability                   | Proposed |
| 0016 | Security baseline                                        | Accepted |
| 0017 | Testing strategy                                         | Accepted |
| 0018 | Code quality tooling and git workflow                    | Accepted |
| 0019 | Runtime, package manager, dependencies                   | Accepted |
| 0020 | CI/CD and deployment                                     | Accepted |
| 0021 | Provider-agnostic payment gateway interface              | Accepted |
| 0022 | Durable notification delivery with Telegram admin alerts | Accepted |

ADRs 0006, 0007, 0010–0014, and 0016–0022 are Accepted. ADR-0015 remains Proposed until the owner selects the self-hosted monitoring product; its logging/redaction baseline is accepted. ADRs 0001–0005 and 0008–0009 remain proposed architectural guidance and should be accepted/reconciled during the final ADR pass before the first code tickets are issued.

## Implementation references

- Local/dev/production orchestration and migration/seed idempotency: `docs/architecture/local-development-deployment.md` and ADR-0007/0019/0020.
- Domain data model and transition contracts are under `docs/architecture/` and MUST be reviewed before database/payment tickets.
