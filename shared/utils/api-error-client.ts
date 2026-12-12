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

/** `data.fieldErrors` of the standard error body (field to message codes), or an empty object. */
export function parseFieldErrors(error: unknown): Record<string, string[]> {
  const raw = (error as { data?: { data?: { fieldErrors?: unknown } } } | null)?.data?.data?.fieldErrors;
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
  const result: Record<string, string[]> = {};
  for (const [field, messages] of Object.entries(raw)) {
    if (Array.isArray(messages) && messages.every((message) => typeof message === "string")) result[field] = messages as string[];
  }
  return result;
}

/** `data.missingCount` of a `422 prices_incomplete` body (published perfumes still without the size's price), or null. */
export function parseMissingCount(error: unknown): number | null {
  const raw = (error as { data?: { data?: { missingCount?: unknown } } } | null)?.data?.data?.missingCount;
  return typeof raw === "number" && Number.isInteger(raw) && raw >= 0 ? raw : null;
}

/** `data.gatewayLimits` of a `422 gateway_amount_too_large` or `order_amount_too_small` body, or null. */
export function parseGatewayLimits(error: unknown): { minToman: number; maxToman: number } | null {
  const raw = (error as { data?: { data?: { gatewayLimits?: unknown } } } | null)?.data?.data?.gatewayLimits;
  if (typeof raw !== "object" || raw === null) return null;
  const { minToman, maxToman } = raw as { minToman?: unknown; maxToman?: unknown };
  if (typeof minToman !== "number" || typeof maxToman !== "number") return null;
  if (!Number.isSafeInteger(minToman) || !Number.isSafeInteger(maxToman) || minToman < 1 || maxToman < minToman) return null;
  return { minToman, maxToman };
}
