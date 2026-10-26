import type { H3Event } from "h3";
import { findAdminOperation } from "../../shared/constants/admin-operations";
import { auditReasonOf } from "../../shared/constants/audit-reasons";
import { entityIdFromRoute, recordAdminAttempt } from "../services/admin-audit.service";
import type { ApiErrorBody } from "./api-error";
import { useDb } from "./db";
import type { AdminAttemptContext } from "./require-auth";

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Called by the API error handler once a refusal is decided: records a `denied` event when an authenticated admin was
 * refused on a mutating admin route for a recordable reason. It reads only the method, the matched route pattern, the
 * route's `:id` shape and the guard's stash; never the body, query or headers. It never throws and never changes the answer.
 */
export async function recordRefusedAdminAttempt(event: H3Event, body: ApiErrorBody): Promise<void> {
  const attempt = (event.context as { adminAttempt?: AdminAttemptContext }).adminAttempt;
  if (!attempt || !MUTATING.has(event.method)) return;
  const reasonCode = auditReasonOf(body.statusCode, body.data.code);
  if (!reasonCode) return;
  const path = event.path.split("?")[0] ?? "";
  const matched = findAdminOperation(event.method, path);
  if (!matched) return;
  const { operation, params, route } = matched;
  await recordAdminAttempt(
    { db: useDb() },
    {
      actorUserId: attempt.userId,
      action: operation.action,
      entityType: operation.entityType,
      entityId: operation.fixedId ?? entityIdFromRoute(operation.idParam ? params[operation.idParam] : undefined),
      outcome: "denied",
      reasonCode,
      permissions: attempt.permissions,
      method: event.method,
      route,
      correlationId: (event.context as { requestId?: string }).requestId,
    },
  );
}
