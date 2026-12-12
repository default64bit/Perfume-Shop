import { z } from "zod";
import { PAYMENT_MAX_REDIRECTS, TOPUP_LIMITS } from "../../shared/constants/payments";
import type { ZarinpalSettings } from "./config";
import { isTomanAmount, type InitiateRequest, type InitiateResult, type ParsedCallback, type PaymentDiagnostic, type PaymentProvider, type PaymentResult, type VerifyRequest } from "./types";

// The Zarinpal v4 adapter behind the payment port (payments spec "Zarinpal request, verification and
// result mapping"; research `zarinpal-v4-facts`). Everything Zarinpal-specific stays in this file:
// hosts, paths, the Rial unit (Toman x 10 on both calls, no `currency` field), `auto_verify: false`
// on every request, the response codes and their mapping, and the StartPay redirect. HTTP calls
// carry a timeout and are never retried. The merchant id is a secret that exists only in this
// closure: it is sent in request bodies and appears in no result, message or log line. The verify
// body's `card_pan`, `card_hash` and fees are not even read: only the code and `ref_id` are kept.

const HOSTS = { production: "https://payment.zarinpal.com", sandbox: "https://sandbox.zarinpal.com" } as const;
const RIAL_PER_TOMAN = 10;
/** Zarinpal authorities are 36 characters: `A` (production) or `S` (sandbox) and 35 alphanumerics. */
const AUTHORITY = /^[AS][0-9A-Za-z]{35}$/;
const DESCRIPTION_MAX = 500;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/g;

/** Parse a return even when the terminal credentials are unavailable for verification. */
export function parseZarinpalCallback(query: Record<string, unknown>): ParsedCallback | null {
  const authority = query.Authority;
  if (typeof authority !== "string" || !AUTHORITY.test(authority)) return null;
  const status = query.Status;
  return { authority, reported: status === "OK" ? "ok" : status === "NOK" ? "nok" : "unknown" };
}

/** The hosted payment page for an authority, built from the configured host only, never from input. */
export const startPayUrl = (authority: string, sandbox: boolean): string => `${sandbox ? HOSTS.sandbox : HOSTS.production}/pg/StartPay/${authority}`;

// The two shapes of an answer: a success has an object `data` and `errors: []`, a failure has `errors`
// as an object and `data` as `{}` or, from PHP, `[]`. Only the fields below are ever read.
const answerSchema = z.object({
  data: z.union([z.object({ code: z.number().optional(), authority: z.string().optional(), ref_id: z.union([z.number(), z.string()]).optional() }), z.array(z.unknown())]).optional(),
  errors: z.union([z.object({ code: z.number().optional() }), z.array(z.unknown())]).optional(),
});
type Answer = z.infer<typeof answerSchema>;

type CallResult = { kind: "unreachable" } | { kind: "answered"; status: number; answer: Answer | null };

const codeOf = (answer: Answer): number | undefined => {
  if (answer.data && !Array.isArray(answer.data) && typeof answer.data.code === "number") return answer.data.code;
  if (answer.errors && !Array.isArray(answer.errors) && typeof answer.errors.code === "number") return answer.errors.code;
  return undefined;
};

/** A short, safe description: control characters and runs of whitespace collapsed, at most 500 characters, never empty. */
function cleanDescription(value: string | undefined): string {
  const cleaned = (value ?? "").replace(CONTROL, " ").replace(/\s+/g, " ").trim();
  return [...cleaned].slice(0, DESCRIPTION_MAX).join("") || "Payment";
}

const isHttpUrl = (value: string): boolean => {
  try {
    return ["http:", "https:"].includes(new URL(value).protocol);
  } catch {
    return false;
  }
};

export function createZarinpalProvider(settings: ZarinpalSettings, deps: { fetch?: typeof fetch } = {}): PaymentProvider {
  const merchantId = settings.merchantId;
  if (!merchantId) throw new Error("The Zarinpal merchant id is not configured.");
  const host = settings.sandbox ? HOSTS.sandbox : HOSTS.production;
  const doFetch = deps.fetch ?? globalThis.fetch;
  const { minToman, maxToman } = TOPUP_LIMITS;

  /** One POST, one timeout, no retry. A failure to reach Zarinpal or to finish in time is `unreachable`. */
  async function post(path: string, payload: Record<string, unknown>): Promise<CallResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), settings.timeoutMs);
    try {
      const response = await doFetch(`${host}/pg/v4/payment/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      const text = await response.text();
      let answer: Answer | null = null;
      try {
        const parsed = answerSchema.safeParse(JSON.parse(text));
        answer = parsed.success ? parsed.data : null;
      } catch {
        answer = null;
      }
      return { kind: "answered", status: response.status, answer };
    } catch {
      return { kind: "unreachable" };
    } finally {
      clearTimeout(timer);
    }
  }

  const refused = (diagnostic: PaymentDiagnostic): InitiateResult => ({ ok: false, provider: "zarinpal", diagnostic });
  const outcome = (request: VerifyRequest, status: PaymentResult["status"], diagnostic: PaymentDiagnostic, extra: Partial<Pick<PaymentResult, "providerReference" | "amountToman">> = {}): PaymentResult => ({
    status,
    provider: "zarinpal",
    intentId: request.intentId,
    attemptId: request.attemptId,
    authority: request.authority,
    providerReference: extra.providerReference ?? null,
    amountToman: extra.amountToman ?? null,
    diagnostic,
  });

  return {
    name: "zarinpal",
    capabilities: { minAmountToman: minToman, maxAmountToman: maxToman, invalidatesSupersededAuthority: false, maxRedirects: PAYMENT_MAX_REDIRECTS },

    async initiate(request: InitiateRequest): Promise<InitiateResult> {
      if (!isTomanAmount(request.amountToman) || request.amountToman < minToman || request.amountToman > maxToman || !isHttpUrl(request.callbackUrl)) {
        return refused("invalid_request");
      }
      const result = await post("request.json", {
        merchant_id: merchantId,
        amount: request.amountToman * RIAL_PER_TOMAN,
        description: cleanDescription(request.description),
        callback_url: request.callbackUrl,
        metadata: { auto_verify: false, order_id: request.intentId },
      });
      if (result.kind === "unreachable") return refused("timeout");
      if (result.status >= 500) return refused("provider_error");
      if (!result.answer) return refused("unreadable_response");
      const code = codeOf(result.answer);
      if (code === undefined) return refused("unreadable_response");
      if (code !== 100) return refused("provider_failed");
      const authority = result.answer.data && !Array.isArray(result.answer.data) ? result.answer.data.authority : undefined;
      if (!authority || !AUTHORITY.test(authority)) return refused("unreadable_response");
      return { ok: true, provider: "zarinpal", authority, redirectUrl: startPayUrl(authority, settings.sandbox) };
    },

    parseCallback: parseZarinpalCallback,

    async verify(request: VerifyRequest): Promise<PaymentResult> {
      if (typeof request.authority !== "string" || !AUTHORITY.test(request.authority)) return outcome(request, "unknown", "unmatched");
      if (!isTomanAmount(request.amountToman) || request.amountToman > maxToman) return outcome(request, "unknown", "invalid_request");

      const result = await post("verify.json", { merchant_id: merchantId, amount: request.amountToman * RIAL_PER_TOMAN, authority: request.authority });
      if (result.kind === "unreachable") return outcome(request, "unknown", "timeout");
      if (result.status >= 500) return outcome(request, "unknown", "provider_error");
      if (!result.answer) return outcome(request, "unknown", "unreadable_response");

      switch (codeOf(result.answer)) {
        case 100: {
          // Zarinpal checked the amount (a different one answers -50), so the verified amount is the expected one.
          const ref = result.answer.data && !Array.isArray(result.answer.data) ? result.answer.data.ref_id : undefined;
          if (ref === undefined || String(ref).trim() === "") return outcome(request, "unknown", "unreadable_response");
          return outcome(request, "succeeded", "verified", { providerReference: String(ref), amountToman: request.amountToman });
        }
        case 101:
          return outcome(request, "unknown", "already_verified");
        case -50:
          return outcome(request, "unknown", "amount_mismatch");
        case -51:
        case -54:
          return outcome(request, "failed", "provider_failed");
        case -53:
          return outcome(request, "unknown", "unmatched");
        case undefined:
          return outcome(request, "unknown", "unreadable_response");
        default:
          return outcome(request, "unknown", "provider_error");
      }
    },
  };
}
