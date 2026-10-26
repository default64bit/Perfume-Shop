# audit-log: recording denied and failed attempts (plan)

Status: **confirmed by the owner on 2026-10-26 and implemented** (all five questions answered as recommended). Specifies `.specs/audit-log/spec.md` "Failed attempts are recorded safely". Written from the code on `develop` at `1e56a47` and `research/audit-events-catalog` (`research/audit-events-catalog.md` sections 2, 4 and 8). Implemented without a migration; the tests below exist (unit, integration, e2e).

## Why one choke point

Refusals are thrown in three places, none of which can write a durable row:

1. **Route guards** (`server/utils/require-auth.ts`: `requirePermission`, `requireAnyPermission`, `requireAllPermissions`, `requireAdmin`) throw `403 forbidden` before any service runs. 93 admin handlers call them.
2. **Service re-checks** (`if (!actor.has(...)) throw new DomainError(403, ...)` in `admin-refunds` (4), `admin-cancellation-requests`, and the local `forbidden()` helpers of `admin-reconciliation`, `admin-order-detail`, `admin-user-access`) and the `forbidden_section` check (`admin-products.service.ts:124-127`).
3. **Rule guards inside a transaction** (`ownOrder`, `ownReview`, `ownWallet`, `ownAccount`, `ownCase`, `superRequired`, `default_admin_protected`) thrown inside `auditedTransaction`; the throw rolls the transaction back, so a `denied` row written there would be rolled back with it.

Editing 93 handlers and the dozens of throw sites to add a second, out-of-transaction write would be large and easy to forget. Every one of them ends as a `DomainError` that reaches `server/error-handler.ts`, so that is the one place that sees the status, the closed `data.code`, the route and (once the guards stash it) the actor, after the rollback. The design therefore records at the error handler and changes the guards only to hand it the actor.

## Changes (when implemented)

| File | Change |
|---|---|
| `server/utils/require-auth.ts` | Each `require*` guard, after resolving the session and before it throws `403`, sets `event.context.adminAttempt = { userId, permissions: [required keys] }` **only when the session is a valid admin**; non-admin and anonymous refusals set nothing. Also set on success (the actor of the request) so a later service refusal knows who acted. |
| `server/error-handler.ts` | After `toApiErrorBody`, for `/api/v1/admin/**`: if status/code is in the closed recordable set and `adminAttempt` is set, `await recordAdminAttempt(...)` inside try/catch with a 2 s timeout, then answer exactly as before. Never changes status, body or headers. |
| `server/services/admin-audit.service.ts` | Add `recordAdminAttempt(db, attempt)`: dedupe lookup, cap lookup, marker, `insertAuditEvent` on a fresh connection. `auditedTransaction` and `AuditEntry` are **not** changed. |
| `server/repositories/admin-audit.repository.ts` | Add `hasRecentAttempt(db, key, since)` and `countRecentAttempts(db, actorId, since)` using the existing `admin_audit_events_actor_idx (actor_user_id, created_at DESC)`; no new index. |
| `shared/constants/admin-operations.ts` (new) | Registry: `"METHOD /api/v1/admin/<pattern>"` -> `{ action, entityType, idParam? }`. Seeded from the endpoint table of `tests/e2e/admin-guard-matrix.spec.ts`. |
| `shared/constants/audit-reasons.ts` (new) | Closed `reasonCode` set and the `DomainError.data.code` -> `reasonCode` mapping (`forbidden` -> `missing_permission`). Any other code is not recorded. |
| `server/services/admin-refunds.service.ts` | Doc comment only: `500 refund_destination_unreadable` now records a `failed` event through the error handler (was "audits nothing"). |
| Route handlers (93) and the other services | **No code change.** Their behavior is covered by the central path. |

No migration. No change to `admin-shell` guard semantics; its sentence "the helper does not write audit rows itself" stays true (the error handler writes).

## Tests required

Unit (`tests/unit`):
- Reason mapping: every `403` code in `domain-errors.ts` is either mapped to a `reasonCode` or explicitly listed as not recorded; an unknown code is not recorded.
- Registry completeness: every `server/api/v1/admin/**` handler whose method is not `GET` (plus the two reveal routes) has a registry entry whose `entityType`/`idParam` is valid; guard-matrix endpoint list and registry agree.
- `recordAdminAttempt`: builds a summary containing only `reasonCode`, `permissions`, `method`, `route` (and `sections`); a non-uuid `:id` becomes `null`; request body, query and headers never appear.
- Dedupe window boundary (14:59 skipped, 15:01 written) and cap boundary (20th written, 21st writes one marker, 22nd writes nothing, the next window writes again); the skipped paths emit `admin_attempt_not_recorded`.
- Timeout and error: a rejecting or hanging writer yields the original response and one `audit_write_failed` line.

Integration (`tests/integration`, real database, extending `admin-audit.test.ts` and the per-feature suites):
- Route-guard refusal of an admin: one `denied` row with action, entity, `missing_permission`, permissions, correlation id equal to the response `x-request-id`; the mutation did not run.
- Non-admin account and anonymous request: no row, same `401`/`403`.
- Each rule guard writes its `reasonCode`: `own_order` (refund, cancellation approve, record transfer, switch to wallet), `own_review`, `own_wallet`, `own_account`, `own_case`, `super_required`, `forbidden_section`, `default_admin_protected`; in each case the transaction's own changes are absent and no `success` row exists.
- Refund destination: denied reveal on both routes (order and reconciliation case) writes `denied` with no destination; an unreadable destination writes `failed`; a successful reveal still writes exactly one `success` row in its transaction; scan of all audit rows for the IBAN/card/holder name finds nothing (extends the existing scan).
- Existence: refusing a request for a nonexistent uuid and for an existing record yields the same status, body and (stored) row shape.
- Audit-write failure: with the insert forced to fail, the response status/body equal the no-failure run and the guarded action did not happen.
- Rollback isolation: a refusal inside `auditedTransaction` still rolls back the mutation, and the `denied` row survives (written outside the transaction).
- Readers: `trackingEditsOf` ignores a `denied` row for the same order and action.
- Append-only: the recorder performs only `INSERT` (the existing trigger test stays green).

E2E (`tests/e2e/admin-guard-matrix.spec.ts`): the matrix gains an assertion that the admin-without-permission case leaves one `denied` row per mutating endpoint and the non-admin case leaves none.

Not run for this change: no app code exists to test; the checks above are the acceptance tests for the implementing slice.

## Assumptions (unapproved)

- Engineering defaults: dedupe window 15 minutes, cap 20 per actor per rolling 24 hours, 2 s write timeout, one marker per window.
- `action` for body-dependent routes uses a family key (`refund.choose`, `order.transition`) that is not a success key; the future Audit log page needs a label for it from the same registry.
- Concurrent identical refusals may both pass the dedupe lookup and write two rows; this is accepted (no advisory lock).
- The registry is the single source for both the recorder and the page's labels for non-success rows.

## Questions for the product owner (answered 2026-10-26: all recommendations accepted)

1. Reveal failure (`failed`): an undecryptable refund destination currently writes no audit event (unapproved slice-14 assumption in the decision log). Recommended: record it as `failed`, since the spec says failed attempts to access destinations should be recorded.
2. Should unexpected `5xx` on admin mutations also be `failed` events? Recommended no: they are operational faults already in the logs and GlitchTip with the correlation id, and a refusal rolled the mutation back.
3. Should an attempt to disable or demote the default admin (`409 default_admin_protected`) count as a recorded refusal? Recommended yes (it is a protected-account rule, rare, and security-relevant).
4. Confirm the flood-control defaults (15-minute dedupe, 20 per actor per day, one marker), or give different numbers.
5. Confirm that signed-in non-admin accounts and anonymous requests are never written to the audit table (log-only), accepting that probing by shoppers is visible only in operational logs.
