export interface ParsedApiError {
  /** `data.code` of the standard error body, when the server answered. */
  code: string | null;
  retryAfter: number | null;
  status: number | null;
  /** No response at all (offline, DNS, aborted). */
  network: boolean;
}

interface FetchErrorLike {
  status?: number;
  statusCode?: number;
  response?: unknown;
  data?: { data?: { code?: unknown; retryAfter?: unknown } } | null;
}

/** Reads an ofetch error into the standard `{ statusCode, statusMessage, data: { code, retryAfter } }` shape. */
export function parseApiError(error: unknown): ParsedApiError {
  const value = (error ?? {}) as FetchErrorLike;
  const status = value.status ?? value.statusCode ?? null;
  const code = value.data?.data?.code;
  const retryAfter = value.data?.data?.retryAfter;
  return {
    code: typeof code === "string" ? code : null,
    retryAfter: typeof retryAfter === "number" && retryAfter > 0 ? retryAfter : null,
    status,
    network: status === null && !value.response,
  };
}
