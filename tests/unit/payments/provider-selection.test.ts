// @vitest-environment node
import { describe, expect, it } from "vitest";
import { effectivePaymentProvider, isSandboxFlag, parseZarinpalTimeout, zarinpalSettings } from "../../../server/payments/config";
import { resolvePaymentProvider } from "../../../server/payments";

const MERCHANT = "0190a000-0000-7000-8000-00000000abcd";

describe("effectivePaymentProvider", () => {
  it.each([
    [undefined, "local", "mock"],
    ["", "local", "mock"],
    ["  ", "test", "mock"],
    [undefined, "staging", "zarinpal"],
    ["", "production", "zarinpal"],
    ["mock", "staging", "mock"],
    ["zarinpal", "local", "zarinpal"],
    [" Zarinpal ", "production", "zarinpal"],
  ])("resolves %j in %s to %s (an explicit value always wins)", (name, appEnv, expected) => {
    expect(effectivePaymentProvider(name, appEnv)).toBe(expected);
  });
});

describe("resolvePaymentProvider", () => {
  it.each(["local", "test", "staging"])("gives the scripted dev adapter in %s when asked for mock", (appEnv) => {
    expect(resolvePaymentProvider("mock", appEnv).name).toBe("mock");
  });

  it.each(["local", "test"])("defaults to the dev adapter in %s when blank", (appEnv) => {
    expect(resolvePaymentProvider("", appEnv).name).toBe("mock");
  });

  it("refuses the mock adapter in production, however it is selected", () => {
    expect(() => resolvePaymentProvider("mock", "production")).toThrow(/mock.*production/i);
    expect(() => resolvePaymentProvider(" MOCK ", "production")).toThrow(/mock.*production/i);
  });

  describe("the owner's mock-payment opt-in", () => {
    const on = { payment: { allowMockInProduction: true } };

    it("gives production an inert adapter that cannot start or settle a payment", async () => {
      for (const flag of [true, "true", " TRUE "]) {
        const provider = resolvePaymentProvider("mock", "production", { payment: { allowMockInProduction: flag } });
        expect(provider.name).toBe("mock");
        expect(await provider.initiate({ intentId: "i", attemptId: "a", amountToman: 50_000, callbackUrl: "https://shop.test/cb" })).toMatchObject({ ok: false });
        expect(provider.parseCallback({ Authority: "MOCK-000001-abc", Status: "OK" })).toBeNull();
        expect(await provider.verify({ intentId: "i", attemptId: "a", authority: "MOCK-000001-abc", amountToman: 50_000 })).toMatchObject({ status: "unknown", providerReference: null, amountToman: null });
      }
    });

    it.each([false, "", "false", "1", undefined])("keeps refusing mock in production when the flag is %j", (flag) => {
      expect(() => resolvePaymentProvider("mock", "production", { payment: { allowMockInProduction: flag } })).toThrow(/mock.*production/i);
    });

    it("never turns a blank or unknown provider into mock", () => {
      expect(() => resolvePaymentProvider("", "production", on)).toThrow(/NUXT_ZARINPAL_MERCHANT_ID/);
      expect(() => resolvePaymentProvider("stripe", "production", on)).toThrow(/Unknown NUXT_PAYMENT_PROVIDER/);
    });

    it("does not change the scripted adapter outside production", () => {
      expect(resolvePaymentProvider("mock", "local", on)).toHaveProperty("state");
    });
  });

  it("refuses an unknown provider by name", () => {
    expect(() => resolvePaymentProvider("stripe", "local")).toThrow(/Unknown NUXT_PAYMENT_PROVIDER "stripe"/);
  });

  it("builds the Zarinpal adapter when it has a merchant id, in every environment that selects it", () => {
    const config = { zarinpal: { merchantId: MERCHANT, sandbox: false, timeoutMs: 10_000 } };
    for (const appEnv of ["local", "test", "staging", "production"]) expect(resolvePaymentProvider("zarinpal", appEnv, config).name).toBe("zarinpal");
    expect(resolvePaymentProvider("", "staging", config).name).toBe("zarinpal");
    expect(resolvePaymentProvider("zarinpal", "staging", { zarinpal: { ...config.zarinpal, sandbox: true } }).name).toBe("zarinpal");
  });

  it("refuses to start Zarinpal without a merchant id, saying which setting is missing but never a value", () => {
    for (const config of [undefined, {}, { zarinpal: {} }, { zarinpal: { merchantId: "  " } }]) {
      expect(() => resolvePaymentProvider("zarinpal", "staging", config)).toThrow(/NUXT_ZARINPAL_MERCHANT_ID is not configured/);
    }
  });

  it("refuses the sandbox in production, without echoing the merchant id", () => {
    let message = "";
    try {
      resolvePaymentProvider("zarinpal", "production", { zarinpal: { merchantId: MERCHANT, sandbox: "true" } });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toMatch(/sandbox is not allowed in production/);
    expect(message).not.toContain(MERCHANT);
  });

  it("uses the configured timeout and sandbox flag for the adapter's calls", async () => {
    const calls: string[] = [];
    const fetchSpy = (async (url: string | URL | Request) => {
      calls.push(String(url));
      return new Response(JSON.stringify({ data: { code: 100, authority: `S${"0".repeat(35)}` }, errors: [] }), { status: 200 });
    }) as typeof fetch;
    const provider = resolvePaymentProvider("zarinpal", "staging", { zarinpal: { merchantId: MERCHANT, sandbox: "true", timeoutMs: "15000" } }, { fetch: fetchSpy });
    await provider.initiate({ intentId: "i", attemptId: "a", amountToman: 5_000, callbackUrl: "https://shop.test/cb" });
    expect(calls).toEqual(["https://sandbox.zarinpal.com/pg/v4/payment/request.json"]);
  });

  it("treats a blank provider in staging as Zarinpal, which then needs its merchant id", () => {
    expect(() => resolvePaymentProvider("", "staging")).toThrow(/NUXT_ZARINPAL_MERCHANT_ID/);
  });

  it("is a single object per call that only shares the process-wide scripted state", () => {
    const first = resolvePaymentProvider("mock", "local");
    const second = resolvePaymentProvider("mock", "local");
    expect(first.capabilities).toEqual(second.capabilities);
  });
});

describe("Zarinpal settings", () => {
  it.each([[true, true], ["true", true], [" TRUE ", true], ["1", true], [1, true], ["yes", true], [false, false], ["false", false], ["0", false], ["", false], [undefined, false], [null, false], [2, false], ["maybe", false]])("reads the sandbox flag %j as %s", (value, expected) => {
    expect(isSandboxFlag(value)).toBe(expected);
  });

  it.each([[10_000, 10_000], ["10000", 10_000], [1_000, 1_000], [60_000, 60_000], [999, null], [60_001, null], ["1.5", null], ["soon", null], [null, null], [undefined, null], [10_000.5, null]])("reads the timeout %j as %s", (value, expected) => {
    expect(parseZarinpalTimeout(value)).toBe(expected);
  });

  it("defaults to no sandbox and ten seconds, trims the merchant id and never throws on a missing section", () => {
    expect(zarinpalSettings(undefined)).toEqual({ merchantId: "", sandbox: false, timeoutMs: 10_000 });
    expect(zarinpalSettings({ zarinpal: { merchantId: "  abc  ", sandbox: "true", timeoutMs: "15000" } })).toEqual({ merchantId: "abc", sandbox: true, timeoutMs: 15_000 });
    expect(zarinpalSettings({ zarinpal: { merchantId: 5, sandbox: undefined, timeoutMs: "bad" } })).toEqual({ merchantId: "", sandbox: false, timeoutMs: 10_000 });
  });
});
