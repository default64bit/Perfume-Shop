// @vitest-environment node
import { describe, expect, it } from "vitest";
import { effectivePaymentProvider, isSandboxFlag, parseZarinpalTimeout, zarinpalSettings } from "../../../server/payments/config";
import { resolvePaymentProvider } from "../../../server/payments";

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

  it("refuses an unknown provider by name", () => {
    expect(() => resolvePaymentProvider("stripe", "local")).toThrow(/Unknown NUXT_PAYMENT_PROVIDER "stripe"/);
  });

  it("does not build Zarinpal until its adapter exists, and says so, without touching the merchant id", () => {
    expect(() => resolvePaymentProvider("zarinpal", "staging")).toThrow(/Zarinpal adapter is not available/i);
    expect(() => resolvePaymentProvider("", "staging")).toThrow(/Zarinpal adapter is not available/i);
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
