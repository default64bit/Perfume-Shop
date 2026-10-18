export type AdminFailure = "session-ended" | "forbidden";

interface FailureLike {
  status?: number;
  statusCode?: number;
  request?: unknown;
  response?: { url?: unknown } | null;
}

const ADMIN_API = /^\/api\/v1\/admin(\/|$|\?)/;

function requestPath(error: FailureLike): string | null {
  const raw = typeof error.request === "string" ? error.request : error.request instanceof Request ? error.request.url : error.response?.url;
  if (typeof raw !== "string") return null;
  try {
    const url = new URL(raw, "http://local");
    return `${url.pathname}${url.search}`;
  } catch {
    return null;
  }
}

/**
 * What an admin API failure means to the shell: a 401 from `/api/v1/admin/**` is the session ending,
 * a 403 is lost permission. Anything else, including 401/403 from other endpoints, is not ours.
 */
export function classifyAdminFailure(error: unknown): AdminFailure | null {
  if (!error || typeof error !== "object") return null;
  const failure = error as FailureLike;
  const status = failure.status ?? failure.statusCode;
  if (status !== 401 && status !== 403) return null;
  const path = requestPath(failure);
  if (!path || !ADMIN_API.test(path)) return null;
  return status === 401 ? "session-ended" : "forbidden";
}

/** Query/mutation retry policy: never for client errors (so a 401 fires no further request), one retry for a transient failure. */
export function shouldRetryRequest(failureCount: number, error: unknown): boolean {
  const status = (error as FailureLike | undefined)?.status ?? (error as FailureLike | undefined)?.statusCode;
  if (typeof status === "number" && status >= 400 && status < 500) return false;
  return failureCount < 1;
}
