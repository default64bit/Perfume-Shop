// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { createZarinpalProvider, startPayUrl } from "../../../server/payments/zarinpal-provider";
import { PAYMENT_RESULT_KEYS, type InitiateRequest, type VerifyRequest } from "../../../server/payments/types";
import { describeProviderContract } from "../../payments/provider-contract";
import { createZarinpalFake, type VerifyScript } from "../../payments/zarinpal-fake";

const MERCHANT = "0190a000-0000-7000-8000-00000000abcd";
const REQUEST: InitiateRequest = {
  intentId: "0190a000-0000-7000-8000-000000000001",
  attemptId: "0190a000-0000-7000-8000-000000000002",
  amountToman: 150_000,
  callbackUrl: "https://shop.test/api/v1/payments/callback/zarinpal",
  description: "Wallet top-up",
};

function make(options: { sandbox?: boolean; timeoutMs?: number } = {}) {
  const fake = createZarinpalFake();
  const provider = createZarinpalProvider({ merchantId: MERCHANT, sandbox: options.sandbox ?? false, timeoutMs: options.timeoutMs ?? 40 }, { fetch: fake.fetch });
  return { fake, provider };
}
async function initiated(provider: ReturnType<typeof make>["provider"], overrides: Partial<InitiateRequest> = {}) {
  const result = await provider.initiate({ ...REQUEST, ...overrides });
  if (!result.ok) throw new Error(`initiation failed: ${result.diagnostic}`);
  return result;
}
const verifyRequest = (authority: string, overrides: Partial<VerifyRequest> = {}): VerifyRequest => ({ intentId: REQUEST.intentId, attemptId: REQUEST.attemptId, authority, amountToman: REQUEST.amountToman, ...overrides });

// The Zarinpal adapter must pass the same contract as every adapter, with its HTTP mocked.
describeProviderContract("zarinpal (HTTP mocked)", () => {
  const { fake, provider } = make({ timeoutMs: 20 });
  return { provider, arrange: (scenario, { authority }) => fake.arrange(scenario, authority) };
});

afterEach(() => vi.restoreAllMocks());

describe("Zarinpal declaration", () => {
  it("declares the gateway's limits in integer Toman and that it cannot invalidate an earlier authority", () => {
    const { provider } = make();
    expect(provider.name).toBe("zarinpal");
    expect(provider.capabilities).toEqual({ minAmountToman: 1_000, maxAmountToman: 100_000_000, invalidatesSupersededAuthority: false, maxRedirects: 3 });
  });
});

describe("Zarinpal payment request", () => {
  it("posts to the production host with the Rial amount, no currency, auto_verify off, the callback and JSON headers", async () => {
    const { fake, provider } = make();
    await initiated(provider);
    expect(fake.calls).toHaveLength(1);
    const call = fake.calls[0]!;
    expect(call.url).toBe("https://payment.zarinpal.com/pg/v4/payment/request.json");
    expect(call.method).toBe("POST");
    expect(call.headers["content-type"]).toContain("application/json");
    expect(call.headers.accept).toContain("application/json");
    expect(call.body).toEqual({
      merchant_id: MERCHANT,
      amount: 1_500_000,
      description: "Wallet top-up",
      callback_url: REQUEST.callbackUrl,
      metadata: { auto_verify: false, order_id: REQUEST.intentId },
    });
    expect(call.body).not.toHaveProperty("currency");
    expect(Number.isInteger(call.body.amount)).toBe(true);
  });

  it("uses the sandbox host only when the sandbox flag is on", async () => {
    const { fake, provider } = make({ sandbox: true });
    const result = await initiated(provider);
    expect(fake.calls[0]!.url).toBe("https://sandbox.zarinpal.com/pg/v4/payment/request.json");
    expect(result.redirectUrl).toBe(`https://sandbox.zarinpal.com/pg/StartPay/${result.authority}`);
  });

  it.each([
    [1_000, 10_000],
    [100_000_000, 1_000_000_000],
    [1_234_567, 12_345_670],
  ])("converts %s Toman to %s Rial, always an integer", async (toman, rial) => {
    const { fake, provider } = make();
    await initiated(provider, { amountToman: toman });
    expect(fake.calls[0]!.body.amount).toBe(rial);
  });

  it("builds the StartPay URL from the authority and the configured host, never from input", async () => {
    const { provider } = make();
    const result = await initiated(provider);
    expect(result.redirectUrl).toBe(`https://payment.zarinpal.com/pg/StartPay/${result.authority}`);
    expect(result.authority).toMatch(/^[AS][0-9A-Za-z]{35}$/);
    expect(startPayUrl("A00000000000000000000000000000000001", false)).toBe("https://payment.zarinpal.com/pg/StartPay/A00000000000000000000000000000000001");
    expect(startPayUrl("S00000000000000000000000000000000001", true)).toBe("https://sandbox.zarinpal.com/pg/StartPay/S00000000000000000000000000000000001");
  });

  it("sends a clean, bounded description: control characters stripped, 500 characters at most, never empty", async () => {
    const { fake, provider } = make();
    await initiated(provider, { description: "Top-up\u0000 for\n  you\t" });
    expect(fake.calls[0]!.body.description).toBe("Top-up for you");
    await initiated(provider, { description: "ا".repeat(900) });
    expect(String(fake.calls[1]!.body.description)).toHaveLength(500);
    await initiated(provider, { description: "   " });
    expect(String(fake.calls[2]!.body.description).length).toBeGreaterThan(0);
    await initiated(provider, { description: undefined });
    expect(String(fake.calls[3]!.body.description).length).toBeGreaterThan(0);
  });

  it("refuses an amount outside the limits and a bad callback URL without calling Zarinpal", async () => {
    const { fake, provider } = make();
    for (const amountToman of [999, 100_000_001, 0, -5, 1.5]) expect((await provider.initiate({ ...REQUEST, amountToman })).ok).toBe(false);
    expect(await provider.initiate({ ...REQUEST, callbackUrl: "not a url" })).toEqual({ ok: false, provider: "zarinpal", diagnostic: "invalid_request" });
    expect(await provider.initiate({ ...REQUEST, callbackUrl: "javascript:alert(1)" })).toEqual({ ok: false, provider: "zarinpal", diagnostic: "invalid_request" });
    expect(fake.calls).toHaveLength(0);
  });

  it.each([
    ["a validation refusal (-9)", "validation_9", "provider_failed"],
    ["a 5xx", "server_error", "provider_error"],
    ["an unreadable body", "html", "unreadable_response"],
    ["a success without an authority", "no_authority", "unreadable_response"],
  ] as const)("consumes no redirect on %s: no authority, a safe diagnostic", async (_label, mode, diagnostic) => {
    const { fake, provider } = make();
    fake.setRequestMode(mode);
    expect(await provider.initiate(REQUEST)).toEqual({ ok: false, provider: "zarinpal", diagnostic });
  });

  it("times out after the configured time with a timeout diagnostic and exactly one call (no retry)", async () => {
    const { fake, provider } = make({ timeoutMs: 25 });
    fake.setRequestMode("timeout");
    const started = Date.now();
    expect(await provider.initiate(REQUEST)).toEqual({ ok: false, provider: "zarinpal", diagnostic: "timeout" });
    expect(Date.now() - started).toBeGreaterThanOrEqual(20);
    expect(fake.calls).toHaveLength(1);
  });

  it("treats a network failure as unreachable without throwing", async () => {
    const provider = createZarinpalProvider({ merchantId: MERCHANT, sandbox: false, timeoutMs: 50 }, { fetch: (async () => { throw new TypeError("fetch failed"); }) as typeof fetch });
    expect(await provider.initiate(REQUEST)).toEqual({ ok: false, provider: "zarinpal", diagnostic: "timeout" });
  });
});

describe("Zarinpal callback parsing", () => {
  it("reads Authority and Status (OK, NOK, anything else is unknown), nothing else", () => {
    const { provider } = make();
    const authority = "S00000000000000000000000000000000001";
    expect(provider.parseCallback({ Authority: authority, Status: "OK" })).toEqual({ authority, reported: "ok" });
    expect(provider.parseCallback({ Authority: authority, Status: "NOK" })).toEqual({ authority, reported: "nok" });
    expect(provider.parseCallback({ Authority: authority, Status: "ok" })).toEqual({ authority, reported: "unknown" });
    expect(provider.parseCallback({ Authority: authority })).toEqual({ authority, reported: "unknown" });
  });

  it("only accepts a well-formed authority and is case-sensitive about the parameter names", () => {
    const { provider } = make();
    for (const query of [{ authority: "S00000000000000000000000000000000001", Status: "OK" }, { Authority: "short", Status: "OK" }, { Authority: "S0000000000000000000000000000000000100", Status: "OK" }, { Authority: "X00000000000000000000000000000000001", Status: "OK" }, { Authority: "S0000000000000000000000000000000000!", Status: "OK" }]) {
      expect(provider.parseCallback(query), JSON.stringify(query)).toBeNull();
    }
  });
});

describe("Zarinpal verification", () => {
  it("posts the merchant id, the Rial amount and the lowercase authority, once, and nothing else", async () => {
    const { fake, provider } = make();
    const { authority } = await initiated(provider);
    fake.calls.length = 0;
    await provider.verify(verifyRequest(authority));
    expect(fake.calls).toHaveLength(1);
    expect(fake.calls[0]!.url).toBe("https://payment.zarinpal.com/pg/v4/payment/verify.json");
    expect(fake.calls[0]!.body).toEqual({ merchant_id: MERCHANT, amount: 1_500_000, authority });
    expect(fake.calls[0]!.body).not.toHaveProperty("currency");
  });

  it("verifies against the sandbox host when the flag is on", async () => {
    const { fake, provider } = make({ sandbox: true });
    const { authority } = await initiated(provider);
    await provider.verify(verifyRequest(authority));
    expect(fake.calls[1]!.url).toBe("https://sandbox.zarinpal.com/pg/v4/payment/verify.json");
  });

  const MAP: Array<[string, VerifyScript, string, string | null]> = [
    ["100 with a matching amount", "ok", "succeeded", "verified"],
    ["101 (already verified)", "already_101", "unknown", "already_verified"],
    ["-50 (amount mismatch)", "mismatch_50", "unknown", "amount_mismatch"],
    ["-51 (payment failed)", "fail_51", "failed", "provider_failed"],
    ["-54 (invalid authority)", "invalid_54", "failed", "provider_failed"],
    ["-52 (unexpected error)", "unexpected_52", "unknown", "provider_error"],
    ["-10 (terminal or IP)", "terminal_10", "unknown", "provider_error"],
    ["-12 (rate limit)", "rate_12", "unknown", "provider_error"],
    ["-53 (another merchant's authority)", "other_merchant_53", "unknown", "unmatched"],
    ["a 5xx", "server_error", "unknown", "provider_error"],
    ["an unreadable body", "html", "unknown", "unreadable_response"],
    ["100 without a reference", "no_ref", "unknown", "unreadable_response"],
    ["a timeout", "timeout", "unknown", "timeout"],
  ];
  it.each(MAP)("maps %s to %s/%s", async (_label, script, status, diagnostic) => {
    const { fake, provider } = make({ timeoutMs: 25 });
    const { authority } = await initiated(provider);
    fake.script(authority, script);
    const result = await provider.verify(verifyRequest(authority));
    expect(result.status).toBe(status);
    expect(result.diagnostic).toBe(diagnostic);
    if (status !== "succeeded") expect(result.providerReference).toBeNull();
    expect(result).toMatchObject({ provider: "zarinpal", intentId: REQUEST.intentId, attemptId: REQUEST.attemptId, authority });
  });

  it("on success keeps only the reference as text and the expected integer-Toman amount", async () => {
    const { provider } = make();
    const { authority } = await initiated(provider);
    const result = await provider.verify(verifyRequest(authority));
    expect(result).toEqual({
      status: "succeeded",
      provider: "zarinpal",
      intentId: REQUEST.intentId,
      attemptId: REQUEST.attemptId,
      authority,
      providerReference: "900000001",
      amountToman: 150_000,
      diagnostic: "verified",
    });
    expect(Object.keys(result).sort()).toEqual([...PAYMENT_RESULT_KEYS]);
  });

  it("never keeps the card number or its hash, the fees or the raw body anywhere in the result", async () => {
    const { provider } = make();
    const { authority } = await initiated(provider);
    const text = JSON.stringify(await provider.verify(verifyRequest(authority)));
    for (const forbidden of ["5C6E3F0A_SECRET_HASH", "502229", "card_pan", "card_hash", "fee", "wages", "shaparak"]) expect(text).not.toContain(forbidden);
  });

  it("treats a repeat verification of a verified payment as already verified, matched by the same reference, never a second success", async () => {
    const { provider } = make();
    const { authority } = await initiated(provider);
    expect((await provider.verify(verifyRequest(authority))).status).toBe("succeeded");
    const again = await provider.verify(verifyRequest(authority));
    expect(again).toMatchObject({ status: "unknown", diagnostic: "already_verified", providerReference: null });
  });

  it("does not call Zarinpal for an authority that cannot be one, answering unmatched", async () => {
    const { fake, provider } = make();
    for (const authority of ["", "NEVER-ISSUED", "S1", "x".repeat(200)]) {
      expect(await provider.verify(verifyRequest(authority))).toMatchObject({ status: "unknown", diagnostic: "unmatched", providerReference: null });
    }
    expect(fake.calls).toHaveLength(0);
  });

  it("refuses to verify a non-integer or out-of-range amount without calling Zarinpal", async () => {
    const { fake, provider } = make();
    const { authority } = await initiated(provider);
    fake.calls.length = 0;
    for (const amountToman of [0, -1, 2.5, Number.NaN, 2 ** 53]) {
      expect((await provider.verify(verifyRequest(authority, { amountToman }))).status).toBe("unknown");
    }
    expect(fake.calls).toHaveLength(0);
  });

  it("makes exactly one call per verification even when it times out or fails (no retry, ever)", async () => {
    const { fake, provider } = make({ timeoutMs: 20 });
    const { authority } = await initiated(provider);
    fake.calls.length = 0;
    fake.script(authority, "timeout");
    await provider.verify(verifyRequest(authority));
    expect(fake.calls).toHaveLength(1);
    fake.script(authority, "server_error");
    await provider.verify(verifyRequest(authority));
    expect(fake.calls).toHaveLength(2);
  });

  it("accepts the PHP quirk of an empty list instead of an object for data or errors", async () => {
    const provider = createZarinpalProvider({ merchantId: MERCHANT, sandbox: false, timeoutMs: 50 }, {
      fetch: (async () => new Response(JSON.stringify({ data: [], errors: { code: -51, message: "x", validations: [] } }), { status: 401 })) as typeof fetch,
    });
    const result = await provider.verify(verifyRequest("S00000000000000000000000000000000001"));
    expect(result).toMatchObject({ status: "failed", diagnostic: "provider_failed" });
  });
});

describe("the merchant id is a secret", () => {
  it("never appears in any outcome, diagnostic or logged line, whatever happens", async () => {
    const lines: string[] = [];
    for (const method of ["log", "info", "warn", "error", "debug"] as const) vi.spyOn(console, method).mockImplementation((...args) => void lines.push(args.map(String).join(" ")));
    const stdout = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => (lines.push(String(chunk)), true));
    const stderr = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => (lines.push(String(chunk)), true));
    const { fake, provider } = make({ timeoutMs: 20 });
    const results: unknown[] = [];
    results.push(await provider.initiate(REQUEST));
    const { authority } = await initiated(provider);
    for (const script of ["ok", "fail_51", "unexpected_52", "mismatch_50", "already_101", "timeout", "server_error", "html", "terminal_10"] as VerifyScript[]) {
      const { authority: next } = await initiated(provider);
      fake.script(next, script);
      results.push(await provider.verify(verifyRequest(next)));
    }
    for (const mode of ["timeout", "server_error", "html", "validation_9", "no_authority"] as const) {
      fake.setRequestMode(mode);
      results.push(await provider.initiate(REQUEST));
    }
    void authority;
    expect(JSON.stringify(results)).not.toContain(MERCHANT);
    expect(lines.join("\n")).not.toContain(MERCHANT);
    expect(stdout).toBeDefined();
    expect(stderr).toBeDefined();
  });

  it("does not expose the merchant id as a property of the provider", () => {
    const { provider } = make();
    expect(JSON.stringify(provider)).not.toContain(MERCHANT);
    expect(Object.keys(provider).sort()).toEqual(["capabilities", "initiate", "name", "parseCallback", "verify"]);
  });
});
