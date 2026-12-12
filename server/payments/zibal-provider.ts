import { z } from "zod";
import { TOPUP_LIMITS } from "../../shared/constants/payments";
import type { ZibalSettings } from "./config";
import { isTomanAmount, type InitiateRequest, type InitiateResult, type ParsedCallback, type PaymentDiagnostic, type PaymentProvider, type PaymentResult, type VerifyRequest } from "./types";

// The standard Zibal IPG adapter behind the payment port (ADR-0021; issue #463 / #468).
// Everything Zibal-specific stays in this file: the HTTPS host, `/v1/request`, `/v1/verify`,
// `/start/{trackId}`, the Rial unit (integer Toman x 10 computed once), lossless preservation of
// large numeric `trackId`/`refNumber` identifiers, and result-code normalization. HTTP calls use
// a bounded timeout and are never retried. The merchant id stays in this closure and appears in no
// result, message or log line. Card numbers and raw payloads are never read or persisted.

const HOST = "https://gateway.zibal.ir";
const RIAL_PER_TOMAN = 10;
/** Lossless positive integer identifier (supports >53-bit Zibal trackId values). */
const TRACK_ID = /^[1-9]\d{0,31}$/;
// eslint-disable-next-line no-control-regex
const ORDER_ID = /^[^\u0000-\u001f\u007f-\u009f]{1,128}$/;
const DESCRIPTION_MAX = 500;
// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/g;

/** The hosted payment page for a Zibal trackId, built from the configured HTTPS host only. */
export const zibalStartUrl = (trackId: string): string => `${HOST}/start/${trackId}`;

/**
 * Parse an unsigned Zibal GET callback even when terminal credentials are unavailable for
 * verification. Requires a valid numeric `trackId` and non-empty `orderId` (attempt ID).
 */
export function parseZibalCallback(query: Record<string, unknown>): ParsedCallback | null {
  const trackId = typeof query.trackId === "string" ? query.trackId.trim() : typeof query.trackId === "number" && Number.isSafeInteger(query.trackId) ? String(query.trackId) : "";
  const orderId = typeof query.orderId === "string" ? query.orderId.trim() : "";
  if (!TRACK_ID.test(trackId) || !ORDER_ID.test(orderId)) return null;
  const success = typeof query.success === "string" ? query.success.trim() : typeof query.success === "number" ? String(query.success) : "";
  const reported = success === "1" ? "ok" : success === "0" ? "nok" : "unknown";
  return { authority: trackId, reported, attemptId: orderId };
}

/**
 * Quote bare integer `trackId` and `refNumber` JSON properties before `JSON.parse` so identifiers
 * larger than `Number.MAX_SAFE_INTEGER` (2^53 - 1) never lose precision.
 */
function parseLosslessZibalJson(text: string): unknown {
  const preserved = text.replace(/("(?:trackId|refNumber)"\s*:\s*)(-?\d+)(?=\s*[,}\]])/g, '$1"$2"');
  return JSON.parse(preserved);
}

const requestAnswerSchema = z.object({
  result: z.number().int(),
  trackId: z.string().optional(),
});

const verifyAnswerSchema = z.object({
  result: z.number().int(),
  status: z.number().int().optional(),
  amount: z.number().int().optional(),
  refNumber: z.union([z.string(), z.null()]).optional(),
  orderId: z.union([z.string(), z.null()]).optional(),
});

type CallResult<T> = { kind: "unreachable" } | { kind: "answered"; status: number; answer: T | null };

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

export function createZibalProvider(settings: ZibalSettings, deps: { fetch?: typeof fetch } = {}): PaymentProvider {
  const merchantId = settings.merchantId;
  if (!merchantId) throw new Error("The Zibal merchant id is not configured.");
  const doFetch = deps.fetch ?? globalThis.fetch;
  const minToman = TOPUP_LIMITS.minToman;
  const maxToman = Math.min(Math.max(settings.maxAmountToman, minToman), TOPUP_LIMITS.maxToman);

  /** One HTTPS POST, one bounded timeout, no retry. */
  async function post<T>(path: string, body: string, schema: z.ZodType<T>): Promise<CallResult<T>> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), settings.timeoutMs);
    try {
      const response = await doFetch(`${HOST}/v1/${path}`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body,
        signal: controller.signal,
      });
      const text = await response.text();
      let answer: T | null = null;
      try {
        const parsed = schema.safeParse(parseLosslessZibalJson(text));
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

  const refused = (diagnostic: PaymentDiagnostic): InitiateResult => ({ ok: false, provider: "zibal", diagnostic });
  const outcome = (
    request: VerifyRequest,
    status: PaymentResult["status"],
    diagnostic: PaymentDiagnostic,
    extra: Partial<Pick<PaymentResult, "providerReference" | "amountToman">> = {},
  ): PaymentResult => ({
    status,
    provider: "zibal",
    intentId: request.intentId,
    attemptId: request.attemptId,
    authority: request.authority,
    providerReference: extra.providerReference ?? null,
    amountToman: extra.amountToman ?? null,
    diagnostic,
  });

  return {
    name: "zibal",
    capabilities: {
      minAmountToman: minToman,
      maxAmountToman: maxToman,
      invalidatesSupersededAuthority: false,
      maxRedirects: 1,
      verifyOnFailure: true,
    },

    async initiate(request: InitiateRequest): Promise<InitiateResult> {
      if (!isTomanAmount(request.amountToman) || request.amountToman < minToman || request.amountToman > maxToman || !isHttpUrl(request.callbackUrl) || !ORDER_ID.test(request.attemptId)) {
        return refused("invalid_request");
      }
      const amountRial = request.amountToman * RIAL_PER_TOMAN;
      const body = JSON.stringify({
        merchant: merchantId,
        amount: amountRial,
        callbackUrl: request.callbackUrl,
        orderId: request.attemptId,
        description: cleanDescription(request.description),
      });
      const result = await post("request", body, requestAnswerSchema);
      if (result.kind === "unreachable") return refused("timeout");
      if (result.status >= 500) return refused("provider_error");
      if (!result.answer) return refused("unreadable_response");
      if (result.answer.result !== 100) return refused("provider_failed");
      const trackId = result.answer.trackId?.trim();
      if (!trackId || !TRACK_ID.test(trackId)) return refused("unreadable_response");
      return { ok: true, provider: "zibal", authority: trackId, redirectUrl: zibalStartUrl(trackId) };
    },

    parseCallback: parseZibalCallback,

    async verify(request: VerifyRequest): Promise<PaymentResult> {
      if (typeof request.authority !== "string" || !TRACK_ID.test(request.authority)) return outcome(request, "unknown", "unmatched");
      if (!isTomanAmount(request.amountToman) || request.amountToman < minToman || request.amountToman > maxToman) return outcome(request, "unknown", "invalid_request");

      const expectedRial = request.amountToman * RIAL_PER_TOMAN;
      // Serialize trackId as a raw JSON integer (validated digits-only) to stay lossless for >53-bit IDs.
      const body = `{"merchant":${JSON.stringify(merchantId)},"trackId":${request.authority}}`;
      const result = await post("verify", body, verifyAnswerSchema);
      if (result.kind === "unreachable") return outcome(request, "unknown", "timeout");
      if (result.status >= 500) return outcome(request, "unknown", "provider_error");
      if (!result.answer) return outcome(request, "unknown", "unreadable_response");

      switch (result.answer.result) {
        case 100: {
          if (result.answer.status !== 1) return outcome(request, "unknown", "provider_error");
          if (result.answer.orderId !== request.attemptId) return outcome(request, "unknown", "unmatched");
          if (result.answer.amount !== expectedRial) return outcome(request, "unknown", "amount_mismatch");
          const ref = result.answer.refNumber?.trim();
          if (!ref || ref === "0") return outcome(request, "unknown", "unreadable_response");
          return outcome(request, "succeeded", "verified", { providerReference: ref, amountToman: request.amountToman });
        }
        case 201:
          return outcome(request, "unknown", "already_verified");
        case 202:
          return outcome(request, "unknown", "in_progress");
        case 203:
          return outcome(request, "unknown", "unmatched");
        default:
          return outcome(request, "unknown", "provider_error");
      }
    },
  };
}
