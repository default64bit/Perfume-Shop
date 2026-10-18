/**
 * Typed domain error thrown by services (ADR-0015). It carries the h3-compatible `statusCode`,
 * `statusMessage` and `data` fields, so `createError`/the API error handler turn it into the
 * standard body without services depending on h3.
 */
export class DomainError extends Error {
  readonly statusCode: number;
  readonly statusMessage: string;
  readonly data: { code: string; retryAfter?: number; fieldErrors?: Record<string, string[]> };

  constructor(
    statusCode: number,
    statusMessage: string,
    code: string,
    extra: { retryAfter?: number; fieldErrors?: Record<string, string[]> } = {},
  ) {
    super(code);
    this.name = "DomainError";
    this.statusCode = statusCode;
    this.statusMessage = statusMessage;
    this.data = { code, ...extra };
  }
}

export const tooManyRequests = (code: string, retryAfter: number) =>
  new DomainError(429, "Too Many Requests", code, { retryAfter });

export const serviceUnavailable = (code: string) => new DomainError(503, "Service Unavailable", code);
