// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolvePaymentProvider } from "../../../server/payments";
import { parseZibalCallback, createZibalProvider, zibalStartUrl } from "../../../server/payments/zibal-provider";
import { PAYMENT_RESULT_KEYS, type InitiateRequest, type VerifyRequest } from "../../../server/payments/types";
import { describeProviderContract } from "../../payments/provider-contract";
import { createZibalFake } from "../../payments/zibal-fake";

const MERCHANT = "zibal-secret-merchant-opaque-id";
const REQUEST: InitiateRequest = {
  intentId: "0190a000-0000-7000-8000-000000000001",
  attemptId: "0190a000-0000-7000-8000-000000000002",
  amountToman: 150_000,
  callbackUrl: "https://shop.test/api/v1/payments/callback/zibal",
  description: "Wallet top-up",
};

function make(options: { maxAmountToman?: number; timeoutMs?: number; largeIds?: boolean } = {}) {
  const fake = createZibalFake({ largeIds: options.largeIds });
  const provider = createZibalProvider({ merchantId: MERCHANT, maxAmountToman: options.maxAmountToman ?? 100_000_000, timeoutMs: options.timeoutMs ?? 40 }, { fetch: fake.fetch });
  return { fake, provider };
}

describeProviderContract("zibal (HTTP mocked)", () => {
  const { fake, provider } = make({ timeoutMs: 20 });
  return {
    provider,
    arrange: (scenario, { authority }) => fake.arrange(scenario, authority),
    callbackQuery: (authority, reported) => ({
      trackId: authority,
      orderId: REQUEST.attemptId,
      success: reported === "ok" ? "1" : reported === "nok" ? "0" : reported,
    }),
    supportsDefiniteVerifyFailure: false,
  };
});

afterEach(() => vi.restoreAllMocks());

describe("Zibal adapter", () => {
  it("declares single-link, verify-on-failure, and configured ceiling capabilities", () => {
    const { provider } = make({ maxAmountToman: 50_000 });
    expect(provider.name).toBe("zibal");
    expect(provider.capabilities).toEqual({
      minAmountToman: 1_000,
      maxAmountToman: 50_000,
      invalidatesSupersededAuthority: false,
      maxRedirects: 1,
      verifyOnFailure: true,
    });
  });

  it("posts JSON to /v1/request with integer Rials, attemptId as orderId, and builds the HTTPS start URL", async () => {
    const { fake, provider } = make();
    const res = await provider.initiate(REQUEST);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(fake.calls).toHaveLength(1);
    const call = fake.calls[0]!;
    expect(call.url).toBe("https://gateway.zibal.ir/v1/request");
    expect(call.method).toBe("POST");
    expect(call.body).toEqual({
      merchant: MERCHANT,
      amount: 1_500_000,
      callbackUrl: REQUEST.callbackUrl,
      orderId: REQUEST.attemptId,
      description: "Wallet top-up",
    });
    expect(res.redirectUrl).toBe(zibalStartUrl(res.authority));
    expect(res.redirectUrl).toMatch(/^https:\/\/gateway\.zibal\.ir\/start\/[1-9]\d+$/);
  });

  it("preserves >53-bit numeric trackId and refNumber losslessly across request and verify, and discards card/secret data", async () => {
    const { fake, provider } = make({ largeIds: true });
    const initiated = await provider.initiate(REQUEST);
    expect(initiated.ok).toBe(true);
    if (!initiated.ok) return;
    expect(initiated.authority).toBe("9007199254740993001");

    const verified = await provider.verify({
      intentId: REQUEST.intentId,
      attemptId: REQUEST.attemptId,
      authority: initiated.authority,
      amountToman: REQUEST.amountToman,
    } satisfies VerifyRequest);
    expect(verified).toEqual({
      status: "succeeded",
      provider: "zibal",
      intentId: REQUEST.intentId,
      attemptId: REQUEST.attemptId,
      authority: "9007199254740993001",
      providerReference: "9007199254740998001",
      amountToman: REQUEST.amountToman,
      diagnostic: "verified",
    });
    expect(Object.keys(verified).sort()).toEqual([...PAYMENT_RESULT_KEYS]);
    expect(JSON.stringify(verified)).not.toContain(MERCHANT);
    expect(JSON.stringify(verified)).not.toContain("6037");
    expect(fake.calls[1]!.rawBody).toContain('"trackId":9007199254740993001');
  });

  it("normalizes 201, early 202, mismatches, missing refNumber, and timeouts to unknown for individual review", async () => {
    const cases = [
      ["already_201", "already_verified"],
      ["early_202", "in_progress"],
      ["invalid_203", "unmatched"],
      ["mismatch_amount", "amount_mismatch"],
      ["mismatch_order", "unmatched"],
      ["bad_status", "provider_error"],
      ["no_ref", "unreadable_response"],
      ["timeout", "timeout"],
      ["server_error", "provider_error"],
      ["html", "unreadable_response"],
    ] as const;
    for (const [script, diagnostic] of cases) {
      const { fake, provider } = make({ timeoutMs: 15 });
      const init = await provider.initiate(REQUEST);
      if (!init.ok) throw new Error("expected init");
      fake.script(init.authority, script);
      const res = await provider.verify({ intentId: REQUEST.intentId, attemptId: REQUEST.attemptId, authority: init.authority, amountToman: REQUEST.amountToman });
      expect(res, script).toMatchObject({ status: "unknown", diagnostic, providerReference: null, amountToman: null });
    }
  });

  it("validates unsigned GET callback parameters and correlates trackId + orderId", () => {
    expect(parseZibalCallback({ trackId: "9007199254740993001", success: "1", orderId: "attempt-1" })).toEqual({
      authority: "9007199254740993001",
      reported: "ok",
      attemptId: "attempt-1",
    });
    expect(parseZibalCallback({ trackId: "4100000001", success: "0", orderId: "attempt-1" })).toEqual({
      authority: "4100000001",
      reported: "nok",
      attemptId: "attempt-1",
    });
    expect(parseZibalCallback({ trackId: "4100000001", success: "1" })).toBeNull();
    expect(parseZibalCallback({ trackId: "abc", success: "1", orderId: "attempt-1" })).toBeNull();
  });

  it("selects zibal in non-production and production with real opaque merchant id, refusing blank, invalid cap, and test id in production", () => {
    const testProvider = resolvePaymentProvider("zibal", "test", { zibal: { merchantId: "zibal", maxAmountToman: "250000" } });
    expect(testProvider.name).toBe("zibal");
    expect(testProvider.capabilities.maxAmountToman).toBe(250_000);

    const prodProvider = resolvePaymentProvider("zibal", "production", { zibal: { merchantId: "opaque-real-merchant-token-64", maxAmountToman: "" } });
    expect(prodProvider.name).toBe("zibal");
    expect(prodProvider.capabilities.maxAmountToman).toBe(100_000_000);

    expect(() => resolvePaymentProvider("zibal", "test", { zibal: { merchantId: "" } })).toThrow(/NUXT_ZIBAL_MERCHANT_ID/);
    expect(() => resolvePaymentProvider("zibal", "test", { zibal: { merchantId: "zibal", maxAmountToman: "500" } })).toThrow(/NUXT_ZIBAL_MAX_AMOUNT_TOMAN/);
    expect(() => resolvePaymentProvider("zibal", "production", { zibal: { merchantId: "zibal" } })).toThrow(/test merchant/i);
  });
});
