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
| 0007 | Database migration workflow                              | Proposed |
| 0008 | Schema validation at every boundary                      | Proposed |
| 0009 | API design conventions                                   | Proposed |
| 0010 | Authentication and authorization                         | Accepted |
| 0011 | Data fetching and state management                       | Accepted |
| 0012 | UI: Tailwind CSS v4 and shadcn-vue, isolated surfaces    | Accepted |
| 0013 | Rendering strategy with route rules                      | Proposed |
| 0014 | Configuration and secrets                                | Proposed |
| 0015 | Error handling, logging, observability                   | Proposed |
| 0016 | Security baseline                                        | Proposed |
| 0017 | Testing strategy                                         | Proposed |
| 0018 | Code quality tooling and git workflow                    | Proposed |
| 0019 | Runtime, package manager, dependencies                   | Proposed |
| 0020 | CI/CD and deployment                                     | Proposed |
| 0021 | Provider-agnostic payment gateway interface              | Accepted |
| 0022 | Durable notification delivery with Telegram admin alerts | Proposed |

ADRs 0006, 0010, 0011, 0012, and 0021 record accepted decisions. ADR-0022 proposes a durable notification-outbox approach and must be reviewed in the technical-readiness round. Other ADRs remain proposed defaults until reviewed and explicitly accepted.
