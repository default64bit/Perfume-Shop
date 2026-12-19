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
  /** `publication_invalid`: stable keys of the unmet publication requirements; `permission_prerequisites`: the missing `{ key, needs }` pairs. */
  missing?: string[] | { key: string; needs: string }[];
  /** `limit_below_usage`: the redemptions the code already has. */
  usedCount?: number;
  /** `phone_in_use`: the account that already has the phone. */
  userId?: string;
  /** `in_use` on a role: how many accounts hold it. */
  memberCount?: number;
  /** `in_use` on a blog category: how many articles reference it. */
  articleCount?: number;
  /** `prices_incomplete`: published perfumes that lack the size's price. */
  missingCount?: number;
  /** `insufficient_funds`: the wallet's current available-to-spend amount. */
  availableToman?: number;
  /** `stale_version`: the document as it is now. */
  current?: Record<string, unknown>;
  /** `case_subject_live`: when the order or top-up ends. A bulk refusal names the case it stopped at (`caseId`). */
  deadlineAt?: string;
  caseId?: string;
  /** `import_over_cap`: the cap that was broken, its limit and the actual value. `import_invalid_file`: where the file is wrong. */
  cap?: string;
  limit?: number;
  actual?: number;
  issues?: { code: string; path: string }[];
  /** `unsupported_type` for an animated image (the API body does not carry it; the import words it apart). */
  animated?: boolean;
  /** `gateway_amount_too_large` / `order_amount_too_small`: the active gateway's inclusive limits. */
  gatewayLimits?: { minToman: number; maxToman: number };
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
/** A record other records still depend on; `memberCount` says how many accounts hold a role that cannot be deleted. */
export const inUse = (memberCount?: number) => new DomainError(409, "Conflict", "in_use", memberCount === undefined ? {} : { memberCount });
export const duplicateName = (field: string) => new DomainError(409, "Conflict", "duplicate_name", { fieldErrors: { [field]: ["duplicate_name"] } });
export const duplicateSize = () => new DomainError(409, "Conflict", "duplicate_size", { fieldErrors: { sizeMl: ["duplicate_size"] } });
/** Enabling a bottle size while published perfumes still lack its price (admin-bottle-sizes spec). */
export const pricesIncomplete = (missingCount: number) => new DomainError(422, "Unprocessable Entity", "prices_incomplete", { missingCount });
export const forbiddenSection = (sections: string[]) => new DomainError(403, "Forbidden", "forbidden_section", { sections });
export const slugTaken = () => new DomainError(409, "Conflict", "slug_taken", { fieldErrors: { slug: ["slug_taken"] } });
export const duplicateSlug = () => new DomainError(409, "Conflict", "duplicate_slug", { fieldErrors: { slug: ["duplicate_slug"] } });
export const incompleteArticle = (missing: string[]) => new DomainError(422, "Unprocessable Entity", "incomplete_article", { missing });
export const blogCategoryInUse = (articleCount: number) => new DomainError(409, "Conflict", "in_use", { articleCount });
/** `current` names where the record is now (an order's `{ state }`) when a second actor lost the race. */
export const invalidTransition = (current?: Record<string, unknown>) => new DomainError(409, "Conflict", "invalid_transition", current ? { current } : {});
export const staleVersion = (current: Record<string, unknown>) => new DomainError(409, "Conflict", "stale_version", { current });
export const publicationInvalid = (missing: string[], fieldErrors: Record<string, string[]> = {}) =>
  new DomainError(422, "Unprocessable Entity", "publication_invalid", { missing, fieldErrors });
export const mediaInvalid = () => new DomainError(422, "Unprocessable Entity", "media_invalid");

// Business errors of admin review moderation and wallet adjustments (admin-reviews, admin-wallets specs).
export const ownReview = () => new DomainError(403, "Forbidden", "own_review");
export const ownWallet = () => new DomainError(403, "Forbidden", "own_wallet");
export const insufficientFunds = (availableToman: number) => new DomainError(422, "Unprocessable Entity", "insufficient_funds", { availableToman });
export const idempotencyConflict = () => new DomainError(409, "Conflict", "idempotency_conflict");

// Business errors of admin discounts, roles and users (admin-discounts, admin-roles, admin-users specs).
export const duplicateCode = () => new DomainError(409, "Conflict", "duplicate_code", { fieldErrors: { code: ["duplicate_code"] } });
export const limitBelowUsage = (usedCount: number) => new DomainError(422, "Unprocessable Entity", "limit_below_usage", { usedCount, fieldErrors: { maxRedemptions: ["limit_below_usage"] } });
/** A used code's code text and percentage cannot change; `fields` names the ones the request tried to change. */
export const fieldLocked = (fields: string[]) => new DomainError(409, "Conflict", "field_locked", { fieldErrors: Object.fromEntries(fields.map((field) => [field, ["field_locked"]])) });
export const superRoleProtected = () => new DomainError(409, "Conflict", "super_role_protected");
export const permissionPrerequisites = (missing: { key: string; needs: string }[]) => new DomainError(422, "Unprocessable Entity", "permission_prerequisites", { missing });
export const ownAccount = () => new DomainError(403, "Forbidden", "own_account");
export const superRequired = () => new DomainError(403, "Forbidden", "super_required");
export const phoneInUse = (userId: string) => new DomainError(409, "Conflict", "phone_in_use", { userId, fieldErrors: { phone: ["phone_in_use"] } });
export const lastRole = () => new DomainError(422, "Unprocessable Entity", "last_role");
export const accountDisabled = () => new DomainError(409, "Conflict", "account_disabled");

// Upload errors (admin-media spec). `rate_limited` is `tooManyRequests`.
export const unsupportedType = () => new DomainError(415, "Unsupported Media Type", "unsupported_type");
export const tooLarge = () => new DomainError(413, "Payload Too Large", "too_large");
export const notDecodable = () => new DomainError(422, "Unprocessable Entity", "not_decodable");
export const tooManyPixels = () => new DomainError(422, "Unprocessable Entity", "too_many_pixels");

export const validationFailed = (fieldErrors: Record<string, string[]>) => new DomainError(400, "Bad Request", "validation_failed", { fieldErrors });

// Business errors of checkout, orders, cancellations, refunds and reconciliation (orders effort; checkout,
// admin-orders, admin-cancellation-requests, refunds, admin-payment-reconciliation and admin-shop-settings specs).
/** `current` is the fresh quote the page swaps in; the client never resubmits automatically. */
export const quoteExpired = (current: Record<string, unknown>) => new DomainError(409, "Conflict", "quote_expired", { current });
export const quoteStale = (current: Record<string, unknown>) => new DomainError(409, "Conflict", "quote_stale", { current });
export const orderOpenLimit = () => new DomainError(409, "Conflict", "order_open_limit");
export const orderRateLimited = (retryAfter: number) => tooManyRequests("order_rate_limited", retryAfter);
export const orderNotPayable = () => new DomainError(409, "Conflict", "order_not_payable");
export const orderRedirectLimit = () => new DomainError(409, "Conflict", "order_redirect_limit");
export const orderNotCancellable = () => new DomainError(409, "Conflict", "order_not_cancellable");
export const paymentInProgress = () => new DomainError(409, "Conflict", "payment_in_progress");
/** A pending cancellation request blocks `paid -> processing` and `processing -> shipped`. */
export const cancellationPending = () => new DomainError(409, "Conflict", "cancellation_pending");
/** The order is not `paid` or `processing` (never paid, already shipped, or ended), so no cancellation request can be filed. */
export const cancellationNotAllowed = () => new DomainError(409, "Conflict", "cancellation_not_allowed");
export const cancellationRequestPending = () => new DomainError(409, "Conflict", "cancellation_request_pending");
/** Three requests per order, rejected ones included; the shopper contacts the shop instead. */
export const cancellationRequestLimit = () => new DomainError(409, "Conflict", "cancellation_request_limit");
export const ownOrder = () => new DomainError(403, "Forbidden", "own_order");
export const ownCase = () => new DomainError(403, "Forbidden", "own_case");
/** `current` names the decision already taken (its status and the deciding admin's name). */
export const requestAlreadyDecided = (current?: Record<string, unknown>) => new DomainError(409, "Conflict", "request_already_decided", current ? { current } : {});
export const refundAlreadyCompleted = () => new DomainError(409, "Conflict", "refund_already_completed");
export const refundDestinationMissing = () => new DomainError(409, "Conflict", "refund_destination_missing");
export const refundDestinationNotNeeded = () => new DomainError(409, "Conflict", "refund_destination_not_needed");
/** `current` names the resolution already recorded (what, who and when); a bulk refusal also names the case. */
export const caseAlreadyResolved = (current?: Record<string, unknown>, caseId?: string) =>
  new DomainError(409, "Conflict", "case_already_resolved", { ...(current ? { current } : {}), ...(caseId ? { caseId } : {}) });
/** The order is still waiting for payment, or the top-up is still open: "Wait until this order ends (by {deadline})". */
export const caseSubjectLive = (deadlineAt: string, caseId?: string) => new DomainError(409, "Conflict", "case_subject_live", { deadlineAt, ...(caseId ? { caseId } : {}) });
/** A bulk "no money received" only takes the likely-returned-automatically cases. */
export const caseNotLowRisk = (caseId: string) => new DomainError(422, "Unprocessable Entity", "case_not_low_risk", { caseId });
/** `current` holds the shop settings as they are now, so the card can reload them. */
export const staleSettings = (current: Record<string, unknown>) => new DomainError(409, "Conflict", "stale_settings", { current });
// Contact message submission (shop-content spec "Contact messages"). All three are neutral: no counts, no reasons.
/** The form token is missing, malformed or its signature does not match. */
export const contactTokenInvalid = () => new DomainError(422, "Unprocessable Entity", "contact_token_invalid");
/** The token is older than two hours; the page fetches a fresh one. */
export const contactTokenExpired = () => new DomainError(422, "Unprocessable Entity", "contact_token_expired");
/** The token is younger than three seconds; the visitor simply sends again. */
export const contactTooFast = () => new DomainError(422, "Unprocessable Entity", "contact_too_fast");
/** Over the per-hour or per-day limit for the address, the phone or the account; the answer never says which, or how many. */
export const contactRateLimited = () => tooManyRequests("contact_rate_limited", 3600);

/** A Shop content form was saved against an older version; `current` holds the record as it is now, so the tab can reload it. */
/** A rich-text body the sanitizer had to change (script, unsupported tag, unsafe or relative link...): the save is refused, never altered (ADR-0028). */
export const unsupportedContent = (fields: string[]) =>
  new DomainError(422, "Unprocessable Entity", "unsupported_content", { fieldErrors: Object.fromEntries(fields.map((field) => [field, ["unsupported_content"]])) });
export const staleContent = (current: Record<string, unknown>) => new DomainError(409, "Conflict", "stale_content", { current });

// Rejections of a checkout quote (checkout spec "Stable errors"). Field problems and an invalid code are not
// errors: they come back inside a 200 quote.
export const checkoutUnavailable = () => new DomainError(409, "Conflict", "checkout_unavailable");
/** `current.lines` names each unpurchasable line (`perfumeId`, `sizeMl`, `status`) so the page can send the shopper to the cart. */
export const cartLineUnavailable = (lines: Record<string, unknown>[]) => new DomainError(409, "Conflict", "cart_line_unavailable", { current: { lines } });
export const cartInvalid = () => new DomainError(422, "Unprocessable Entity", "cart_invalid");
export const addressNotFound = () => new DomainError(422, "Unprocessable Entity", "address_not_found");
export const giftWrapUnavailable = () => new DomainError(422, "Unprocessable Entity", "gift_wrap_unavailable");
export const gatewayAmountTooLarge = (gatewayLimits?: { minToman: number; maxToman: number }) =>
  new DomainError(422, "Unprocessable Entity", "gateway_amount_too_large", gatewayLimits ? { gatewayLimits } : undefined);
export const orderAmountTooSmall = (gatewayLimits?: { minToman: number; maxToman: number }) =>
  new DomainError(422, "Unprocessable Entity", "order_amount_too_small", gatewayLimits ? { gatewayLimits } : undefined);
export const quoteNotFound = () => new DomainError(404, "Not Found", "quote_not_found");
/** A reorder whose ids are not exactly the current entries (one was added or deleted meanwhile). */
export const staleOrder = (current: Record<string, unknown>) => new DomainError(409, "Conflict", "stale_order", { current });
