// The application-owned payment-provider port (ADR-0021, payments spec "All gateways implement one
// provider contract"). Order, wallet and checkout code depends only on this file; vendor protocols,
// status codes, payload shapes, authority and reference formats and currency units stay inside the
// adapters. Amounts are integer Toman everywhere on this side of the boundary.

/** The normalized outcome of a verification. Only `succeeded` can settle an order or credit a wallet. */
export type PaymentStatus = "succeeded" | "failed" | "cancelled" | "pending" | "unknown" | "unsupported";

/**
 * Safe, application-level diagnostic codes. They are the only detail an outcome carries: never a
 * vendor code, message or payload. `already_verified` and `amount_mismatch` are `unknown` outcomes
 * that open a reconciliation case; they never credit.
 */
export type PaymentDiagnostic =
  | "verified"
  | "provider_failed"
  | "provider_cancelled"
  | "in_progress"
  | "already_verified"
  | "amount_mismatch"
  | "timeout"
  | "unreadable_response"
  | "unmatched"
  | "invalid_request"
  /** The provider refused or failed in a way that proves nothing about the payment (terminal, rate limit, unexpected error). */
  | "provider_error"
  | "unsupported_operation";

/** What an adapter declares about itself. */
export interface PaymentCapabilities {
  /** The adapter's own amount limits in integer Toman; the server enforces them for top-ups. */
  minAmountToman: number;
  maxAmountToman: number;
  /**
   * Whether the provider itself invalidates an earlier authority when a new one is issued. Zarinpal
   * does not, so supersession is enforced locally; a provider whose stale authorities could still
   * capture money must say so here and the application then allows only one redirect.
   */
  invalidatesSupersededAuthority: boolean;
  /**
   * Maximum issued hosted-payment links for one order or wallet top-up. Zarinpal permits up to 3;
   * single-link gateways such as standard Zibal IPG declare 1 (ADR-0021 fallback).
   */
  maxRedirects: number;
  /**
   * Whether an unsigned failure callback signal (`reported === "nok"`) must still trigger the
   * attempt's single server-side verification (true for standard Zibal IPG, false for Zarinpal).
   */
  verifyOnFailure?: boolean;
}

export interface InitiateRequest {
  /** The payment intent (an order or a wallet top-up) and the attempt this redirect belongs to. */
  intentId: string;
  attemptId: string;
  /** Integer Toman within the adapter's limits. */
  amountToman: number;
  /** The server-owned callback URL, built from the configured site URL, never from a request Host. */
  callbackUrl: string;
  /** A short, non-sensitive description the hosted page may show. */
  description?: string;
}

/** A hosted payment was created; the browser is sent to `redirectUrl`. */
export type InitiateResult =
  | { ok: true; provider: string; authority: string; redirectUrl: string }
  /** No authority exists and no redirect is consumed; `diagnostic` says why, safely. */
  | { ok: false; provider: string; diagnostic: PaymentDiagnostic };

/** What the browser's return carries. A signal for correlation only, never proof of payment. */
export interface ParsedCallback {
  authority: string;
  /** What the browser says happened: `ok`, `nok` (the gateway reports a definitive failure), or `unknown`. */
  reported: "ok" | "nok" | "unknown";
  /** Optional opaque attempt ID carried by the callback (e.g. Zibal `orderId`); when present, must match the stored attempt ID. */
  attemptId?: string;
}

export interface VerifyRequest {
  intentId: string;
  attemptId: string;
  /** The authority of the attempt being verified. */
  authority: string;
  /** The amount the application expects, in integer Toman. */
  amountToman: number;
}

/**
 * One normalized verification result. `amountToman` is the verified amount when the provider
 * confirmed one (null when unknown) and `providerReference` the provider's own reference (null unless
 * the payment was verified). Never raw secrets, card data or provider payloads.
 */
export interface PaymentResult {
  status: PaymentStatus;
  provider: string;
  intentId: string;
  attemptId: string;
  authority: string;
  providerReference: string | null;
  amountToman: number | null;
  diagnostic: PaymentDiagnostic;
}

export interface PaymentProvider {
  /** A stable lower-case name, stored with every attempt. */
  readonly name: string;
  readonly capabilities: PaymentCapabilities;
  /** Creates a hosted payment. Never throws for a provider failure: it returns `{ ok: false }`. */
  initiate(request: InitiateRequest): Promise<InitiateResult>;
  /** Reads the browser's return. Synchronous, pure, never throws; null when it cannot be correlated. */
  parseCallback(query: Record<string, unknown>): ParsedCallback | null;
  /**
   * The single server-side verification of one attempt. Never throws and is never retried by the
   * application: a timeout, a bad body or an ambiguous answer is `unknown`, which goes to manual
   * reconciliation. `succeeded` requires the identity, the authority and the amount to match.
   */
  verify(request: VerifyRequest): Promise<PaymentResult>;
}

/** The fields an outcome may carry, for tests and for guarding against vendor data leaking through. */
export const PAYMENT_RESULT_KEYS = ["amountToman", "attemptId", "authority", "diagnostic", "intentId", "provider", "providerReference", "status"] as const;

export const isTomanAmount = (value: unknown): value is number => typeof value === "number" && Number.isSafeInteger(value) && value > 0;
