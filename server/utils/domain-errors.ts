/**
 * Typed domain error thrown by services (ADR-0015). It carries the h3-compatible `statusCode`,
 * `statusMessage` and `data` fields, so `createError`/the API error handler turn it into the
 * standard body without services depending on h3.
 */
export interface DomainErrorData {
  code: string;
  retryAfter?: number;
  fieldErrors?: Record<string, string[]>;
  /** `forbidden_section`: the form sections the actor may not change. */
  sections?: string[];
  /** `publication_invalid`: stable keys of the unmet publication requirements. */
  missing?: string[];
  /** `prices_incomplete`: published perfumes that lack the size's price. */
  missingCount?: number;
  /** `insufficient_funds`: the wallet's current available-to-spend amount. */
  availableToman?: number;
  /** `stale_version`: the document as it is now. */
  current?: Record<string, unknown>;
}

export class DomainError extends Error {
  readonly statusCode: number;
  readonly statusMessage: string;
  readonly data: DomainErrorData;

  constructor(
    statusCode: number,
    statusMessage: string,
    code: string,
    extra: Omit<DomainErrorData, "code"> = {},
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

// Business errors of the admin catalog features (admin-products, admin-taxonomy, admin-media specs).
export const inUse = () => new DomainError(409, "Conflict", "in_use");
export const duplicateName = (field: string) => new DomainError(409, "Conflict", "duplicate_name", { fieldErrors: { [field]: ["duplicate_name"] } });
export const duplicateSize = () => new DomainError(409, "Conflict", "duplicate_size", { fieldErrors: { sizeMl: ["duplicate_size"] } });
/** Enabling a bottle size while published perfumes still lack its price (admin-bottle-sizes spec). */
export const pricesIncomplete = (missingCount: number) => new DomainError(422, "Unprocessable Entity", "prices_incomplete", { missingCount });
export const forbiddenSection = (sections: string[]) => new DomainError(403, "Forbidden", "forbidden_section", { sections });
export const slugTaken = () => new DomainError(409, "Conflict", "slug_taken", { fieldErrors: { slug: ["slug_taken"] } });
export const invalidTransition = () => new DomainError(409, "Conflict", "invalid_transition");
export const staleVersion = (current: Record<string, unknown>) => new DomainError(409, "Conflict", "stale_version", { current });
export const publicationInvalid = (missing: string[], fieldErrors: Record<string, string[]> = {}) =>
  new DomainError(422, "Unprocessable Entity", "publication_invalid", { missing, fieldErrors });
export const mediaInvalid = () => new DomainError(422, "Unprocessable Entity", "media_invalid");

// Business errors of admin review moderation and wallet adjustments (admin-reviews, admin-wallets specs).
export const ownReview = () => new DomainError(403, "Forbidden", "own_review");
export const ownWallet = () => new DomainError(403, "Forbidden", "own_wallet");
export const insufficientFunds = (availableToman: number) => new DomainError(422, "Unprocessable Entity", "insufficient_funds", { availableToman });
export const idempotencyConflict = () => new DomainError(409, "Conflict", "idempotency_conflict");

// Upload errors (admin-media spec). `rate_limited` is `tooManyRequests`.
export const unsupportedType = () => new DomainError(415, "Unsupported Media Type", "unsupported_type");
export const tooLarge = () => new DomainError(413, "Payload Too Large", "too_large");
export const notDecodable = () => new DomainError(422, "Unprocessable Entity", "not_decodable");
export const tooManyPixels = () => new DomainError(422, "Unprocessable Entity", "too_many_pixels");

export const validationFailed = (fieldErrors: Record<string, string[]>) => new DomainError(400, "Bad Request", "validation_failed", { fieldErrors });
