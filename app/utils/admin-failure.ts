import { classifyAdminFailure } from "~~/shared/utils/admin-errors";

export interface AdminFailureDeps {
  endSession: () => void;
  invalidateSession: () => void;
  toastForbidden: () => void;
}

/**
 * Shared reaction to admin API failures (admin-shell spec). A 401 ends the session UI once; a 403
 * refreshes the session so the menu re-gates, with a toast for a mutation (a read shows its own
 * inline alert in the page). Nothing here retries or redirects.
 */
export function handleAdminFailure(error: unknown, kind: "query" | "mutation", deps: AdminFailureDeps) {
  const failure = classifyAdminFailure(error);
  if (failure === "session-ended") deps.endSession();
  else if (failure === "forbidden") {
    deps.invalidateSession();
    if (kind === "mutation") deps.toastForbidden();
  }
}
