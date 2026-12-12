import { PAYMENT_MAX_REDIRECTS, TOPUP_LIMITS } from "../../shared/constants/payments";
import { isTomanAmount, type InitiateRequest, type InitiateResult, type ParsedCallback, type PaymentProvider, type PaymentResult, type VerifyRequest } from "./types";

// The scripted dev adapter (`mock`): the local and test default. It speaks no network protocol; a
// payment's ending is chosen from the dev-only hosted page (or by a test) and replayed at
// verification, so every flow of the payments spec can be driven without a gateway. Production
// configuration refuses it (`resolvePaymentProvider`, `validateRuntimeConfig`).

/** The scripted endings. `nok` is the browser reporting failure; the rest are answers to a verification. */
export const MOCK_SCENARIOS = ["success", "failed", "nok", "unknown", "amount_mismatch", "already_verified", "timeout"] as const;
export type MockScenario = (typeof MOCK_SCENARIOS)[number];
export const isMockScenario = (value: unknown): value is MockScenario => typeof value === "string" && (MOCK_SCENARIOS as readonly string[]).includes(value);

export interface MockPayment {
  authority: string;
  intentId: string;
  attemptId: string;
  amountToman: number;
  callbackUrl: string;
  description: string | null;
  /** The chosen ending; a payment nobody scripted succeeds. */
  scenario: MockScenario | null;
  verified: boolean;
}

/** What the adapter and the dev hosted page share. In memory: it lives as long as the dev server process. */
export interface MockGatewayState {
  payments: Map<string, MockPayment>;
  /** Chooses how a payment ends. Returns false for an authority the mock never issued. */
  script(authority: string, scenario: MockScenario): boolean;
}

export function createMockGatewayState(): MockGatewayState {
  const payments = new Map<string, MockPayment>();
  return {
    payments,
    script(authority, scenario) {
      const payment = payments.get(authority);
      if (!payment) return false;
      payment.scenario = scenario;
      return true;
    },
  };
}

/** The state the running server's mock adapter and its dev hosted page use. */
export const sharedMockGatewayState = createMockGatewayState();

const AUTHORITY = /^[A-Za-z0-9_-]{1,128}$/;
const unknown = (request: VerifyRequest, diagnostic: PaymentResult["diagnostic"]): PaymentResult => ({
  status: "unknown",
  provider: "mock",
  intentId: request.intentId,
  attemptId: request.attemptId,
  authority: request.authority,
  providerReference: null,
  amountToman: null,
  diagnostic,
});

/**
 * The production stand-in behind the owner's mock-payment opt-in. It is inert on purpose: the scripted adapter would
 * settle any unscripted payment as paid, which in production would let a shopper walk through the callback URL for
 * free. This one issues no authority, parses no callback and verifies nothing, so no payment can start or settle.
 */
export function createInertMockPaymentProvider(): PaymentProvider {
  const { minToman, maxToman } = TOPUP_LIMITS;
  return {
    name: "mock",
    capabilities: { minAmountToman: minToman, maxAmountToman: maxToman, invalidatesSupersededAuthority: false, maxRedirects: PAYMENT_MAX_REDIRECTS },
    async initiate(): Promise<InitiateResult> {
      return { ok: false, provider: "mock", diagnostic: "provider_error" };
    },
    parseCallback(): ParsedCallback | null {
      return null;
    },
    async verify(request: VerifyRequest): Promise<PaymentResult> {
      return unknown(request, "unmatched");
    },
  };
}

export function createMockPaymentProvider(
  state: MockGatewayState = sharedMockGatewayState,
  random: () => string = () => Math.random().toString(36).slice(2, 10),
  limits?: { minToman?: number; maxToman?: number; maxRedirects?: number; verifyOnFailure?: boolean },
): PaymentProvider & { state: MockGatewayState } {
  let issued = 0;
  const minToman = limits?.minToman ?? TOPUP_LIMITS.minToman;
  const maxToman = limits?.maxToman ?? TOPUP_LIMITS.maxToman;
  const maxRedirects = limits?.maxRedirects ?? PAYMENT_MAX_REDIRECTS;
  const verifyOnFailure = limits?.verifyOnFailure ?? false;

  return {
    name: "mock",
    state,
    capabilities: { minAmountToman: minToman, maxAmountToman: maxToman, invalidatesSupersededAuthority: false, maxRedirects, ...(verifyOnFailure ? { verifyOnFailure: true } : {}) },

    async initiate(request: InitiateRequest): Promise<InitiateResult> {
      const refuse = (): InitiateResult => ({ ok: false, provider: "mock", diagnostic: "invalid_request" });
      if (!isTomanAmount(request.amountToman) || request.amountToman < minToman || request.amountToman > maxToman) return refuse();
      let origin: string;
      try {
        origin = new URL(request.callbackUrl).origin;
      } catch {
        return refuse();
      }
      issued += 1;
      const authority = `MOCK-${String(issued).padStart(6, "0")}-${random()}`;
      state.payments.set(authority, {
        authority,
        intentId: request.intentId,
        attemptId: request.attemptId,
        amountToman: request.amountToman,
        callbackUrl: request.callbackUrl,
        description: request.description ?? null,
        scenario: null,
        verified: false,
      });
      return { ok: true, provider: "mock", authority, redirectUrl: `${origin}/dev/mock-gateway/${authority}` };
    },

    parseCallback(query: Record<string, unknown>): ParsedCallback | null {
      const authority = query?.Authority;
      if (typeof authority !== "string" || !AUTHORITY.test(authority)) return null;
      const status = query.Status;
      return { authority, reported: status === "OK" ? "ok" : status === "NOK" ? "nok" : "unknown" };
    },

    async verify(request: VerifyRequest): Promise<PaymentResult> {
      const payment = state.payments.get(request.authority);
      // A payment the mock never issued, or one asked about under another identity, cannot be matched.
      if (!payment || payment.intentId !== request.intentId || payment.attemptId !== request.attemptId) return unknown(request, "unmatched");
      if (payment.verified) return unknown(request, "already_verified");
      if (request.amountToman !== payment.amountToman) return unknown(request, "amount_mismatch");

      switch (payment.scenario ?? "success") {
        case "success":
          payment.verified = true;
          return {
            status: "succeeded",
            provider: "mock",
            intentId: request.intentId,
            attemptId: request.attemptId,
            authority: request.authority,
            providerReference: `MOCK-REF-${request.authority}`,
            amountToman: payment.amountToman,
            diagnostic: "verified",
          };
        case "failed":
        case "nok":
          return { ...unknown(request, "provider_failed"), status: "failed" };
        case "amount_mismatch":
          return unknown(request, "amount_mismatch");
        case "already_verified":
          return unknown(request, "already_verified");
        case "timeout":
          return unknown(request, "timeout");
        default:
          return unknown(request, "unreadable_response");
      }
    },
  };
}
