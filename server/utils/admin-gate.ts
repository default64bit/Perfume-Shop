import { createError, getRequestURL, setResponseHeader, type H3Event } from "h3";
import { isAdminAddress } from "../../shared/utils/admin-access";
import type { ResolvedSession } from "../services/session.service";
import { resolveAuthSession } from "./auth-session";

/**
 * The admin gate (admin-shell spec). Any admin address is a plain 404 unless the request carries a
 * live session of an enabled account that holds a role; never a redirect or a 401/403, so the
 * panel's existence is not revealed. The page permission is deliberately not checked here. The 404
 * is then rendered by the storefront `error.vue`, exactly like an unmatched route.
 */
export async function enforceAdminGate(
  event: H3Event,
  resolve: (event: H3Event) => Promise<ResolvedSession | null> = resolveAuthSession,
): Promise<void> {
  if (!isAdminAddress(getRequestURL(event).pathname)) return;
  const session = await resolve(event);
  if (session?.isAdmin) return;
  setResponseHeader(event, "cache-control", "private, no-store");
  setResponseHeader(event, "x-robots-tag", "noindex");
  throw createError({ statusCode: 404, statusMessage: "Not Found" });
}
