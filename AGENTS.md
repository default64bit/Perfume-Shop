# Coding-agent instructions — perfume shop

These instructions apply to every coding agent working in this repository.

## Before touching code

Read the following, in this order:

1. `AGENTS.md`
2. `.specs/constitution.md`
3. `.specs/decision-log.md`
4. `CONTEXT.md`
5. The feature specs for the change under `.specs/<feature>/spec.md`
6. Relevant decisions under `docs/adr/` and `docs/architecture.md`
7. Relevant Figma frames/components, when Figma access is available

The current release target is **v1**, and all features currently present in `.specs/*/spec.md` are in v1 scope.

## Authority and conflict resolution

Use this precedence:

1. Security requirements and core engineering principles in `.specs/constitution.md`.
2. Confirmed product decisions in `.specs/decision-log.md` and explicit requirements in the relevant feature spec. If a confirmed decision and a stale spec sentence conflict, correct the spec before implementation.
3. Relevant ADRs for accepted technical choices.
4. `CONTEXT.md` for domain terminology.
5. Figma for visual style and visual interaction treatment only.
6. Existing code as evidence of current behavior, not as authority when it conflicts with specs.

Do not silently resolve contradictions by choosing whichever source is easiest to implement. Update the specs/decision log or raise the smallest question that unblocks the work.

## Figma: follow the style, complete the gaps

Figma is actively evolving. Its frames may be incomplete, absent for some required screens/states, or inconsistent with written specs.

- Use Figma as the guide for the shop's visual language: color, typography, spacing, component shape, borders, elevation, imagery, density, responsive composition, icons, and interaction appearance.
- Written specs govern functionality: routes, business rules, calculations, permissions, validation, error behavior, and acceptance criteria. Never change product behavior to match a mockup.
- Missing Figma frames do **not** mean a feature is optional. Implement every behavior required by the relevant spec.
- To design a missing page/state, inspect the closest Figma frame and reusable component, then reuse its tokens and patterns. Do not introduce a new design language when the existing system has a suitable pattern.
- Complete relevant loading, empty, validation, disabled, success, failure, confirmation, and mobile/responsive states, even if not separately drawn.
- Support Persian RTL and English LTR according to the configured locale.
- Preserve shadcn-vue/Reka UI keyboard and accessibility behavior while restyling.
- If visual style or layout is genuinely ambiguous, choose the most consistent low-surprise pattern and record the assumption. If business behavior is ambiguous, do not guess: record it in `.specs/decision-log.md` and ask a targeted question.
- Record material mockup/spec conflicts and how they were resolved in the handoff/decision log.

## Spec-first implementation loop

Use a spec-first workflow inspired by Matt Pocock's spec-driven practice; the repository's actual source of truth is `.specs/`. Do not assume an OpenSpec CLI or standard OpenSpec directory structure exists.

1. **Understand.** Summarize the user outcome and read relevant requirements, decisions, glossary, architecture, and Figma.
2. **Find gaps.** Identify unclear words, missing preconditions, state transitions, validation, permissions, data invariants, failure paths, dependencies, and acceptance criteria.
3. **Resolve.** For business ambiguity, propose a default and ask the product owner. Mark proposals as unconfirmed until approved. Don't block unrelated specified work.
4. **Specify.** Requirements describe observable outcomes, not just implementation tasks. Write scenarios using `GIVEN / WHEN / THEN` where a precondition is meaningful. Cover normal path and relevant boundary/failure conditions.
5. **Model.** Before database-backed work, specify entities, columns, relationships, indexes, uniqueness, nullability, money units, ownership, and transactional invariants. Define input/output schemas at API boundaries.
6. **Plan.** Break work into small implementation tasks and tests. Include a constitution check and list assumptions/dependencies.
7. **Implement.** Make only changes needed by the accepted spec. Reuse shared patterns; avoid speculative frameworks and unrelated refactors.
8. **Verify.** Run relevant type checks, lint/tests available in the repo, and add tests for acceptance criteria. For payment changes, test concurrency and callback idempotency.
9. **Report.** Summarize changed files, requirements satisfied, tests run/results, unresolved issues, Figma frames used, and any intentional deviation.

## Technical constraints

- TypeScript throughout; PostgreSQL + Drizzle ORM; Zod validation at server boundaries; Vue Query for API-backed server state; Nuxt/Nitro for the v1 API; same-origin `/api/v1/...` browser requests.
- Do not use Prisma.
- Do not call `$fetch` directly from a page/component for application data; use feature composables with Vue Query. `$fetch` may be the transport inside a query or mutation function.
- Do not mirror remote API cache data into Pinia. Use Pinia for shared client-owned state when appropriate.
- All database access belongs in repositories; business rules belong in services; route handlers validate/authenticate/authorize and translate results/errors.
- Never trust client-provided prices, totals, payment statuses, permissions, or wallet balances.
- V1 serves Iran only. Use integer Toman values internally and in stored calculations; convert currency units only at the Zarinpal integration boundary, according to the payment spec.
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
- a missing or conflicting Figma frame and the pattern used to complete it.

## Required handoff format

At the end of a task, report:

- **Spec(s):** paths and requirements addressed.
- **Implementation:** key files/changes and the reason for each.
- **Design:** Figma frames/components consulted, or how missing designs were completed.
- **Verification:** commands run and their results; say explicitly when tests were not run.
- **Open decisions:** unresolved product questions and any assumptions not yet approved.
