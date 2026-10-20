import { getRouterParam, type H3Event } from "h3";
import { z } from "zod";
import type { AdminActor } from "../services/authorization";
import type { AuditContext } from "../services/admin-audit.service";
import { DomainError } from "./domain-errors";
import { useObjectStorage } from "./object-storage";

/** The audit context of an admin request: who acted, and the request id for log correlation. */
export function auditContext(event: H3Event, actor: AdminActor): AuditContext {
  const requestId = (event.context as { requestId?: string }).requestId;
  return { actorUserId: actor.userId, ...(requestId ? { correlationId: requestId } : {}) };
}

/** A `:id` route parameter that must be a uuid; anything else cannot name a record, so it is a 404. */
export function uuidParam(event: H3Event, name = "id"): string {
  const parsed = z.string().uuid().safeParse(getRouterParam(event, name));
  if (!parsed.success) throw new DomainError(404, "Not Found", "not_found");
  return parsed.data;
}

/** What the services of records that carry an image need in the app: the database, the object store, and the public media origin. */
export function imageOwnerDeps() {
  return { db: useDb(), storage: useObjectStorage(), mediaBaseUrl: useRuntimeConfig().public.mediaBaseUrl };
}
export const brandDeps = imageOwnerDeps;
export const taxonomyDeps = imageOwnerDeps;
