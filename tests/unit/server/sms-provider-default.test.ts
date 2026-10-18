// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { effectiveSmsProvider, resolveSmsProvider, smsStartupWarning } from "../../../server/notifications/providers";
import { exposeTestCode } from "../../../server/utils/auth-config";

describe("effectiveSmsProvider (the dev adapter is the local/test default)", () => {
  it.each([undefined, "", "   "])("defaults to mock in local and test when the setting is %j", (value) => {
    expect(effectiveSmsProvider(value, "local")).toBe("mock");
    expect(effectiveSmsProvider(value, "test")).toBe("mock");
  });

  it.each([undefined, ""])("defaults to disabled in staging and production when the setting is %j", (value) => {
    expect(effectiveSmsProvider(value, "staging")).toBe("disabled");
    expect(effectiveSmsProvider(value, "production")).toBe("disabled");
    expect(effectiveSmsProvider(value, undefined)).toBe("disabled");
  });

  it("honours an explicit value everywhere, including disabled in local", () => {
    expect(effectiveSmsProvider("disabled", "local")).toBe("disabled");
    expect(effectiveSmsProvider(" mock ", "staging")).toBe("mock");
  });
});

describe("the default drives the adapter and the test code together", () => {
  it("resolves the dev adapter and exposes the test code in local with nothing configured", async () => {
    const log = vi.fn();
    const provider = resolveSmsProvider(undefined, "local", log);
    expect(await provider.send({ eventKey: "otp", locale: "en", recipient: "+989120000000", tokens: [] })).toEqual({ ok: true });
    expect(exposeTestCode("local", effectiveSmsProvider(undefined, "local"))).toBe(true);
  });

  it("never exposes a test code outside local/test, whatever is configured", () => {
    for (const env of ["staging", "production", undefined]) {
      for (const setting of [undefined, "", "mock", "disabled"]) {
        expect(exposeTestCode(env, effectiveSmsProvider(setting, env)), `${env}/${setting}`).toBe(false);
      }
    }
  });

  it("still refuses mock and disabled in production, including the empty default", () => {
    for (const setting of [undefined, "", "mock", "disabled"]) {
      expect(() => resolveSmsProvider(setting, "production", () => {})).toThrow(/production/);
    }
  });
});

describe("smsStartupWarning", () => {
  it("warns, pointing at the dev adapter, only when local/test resolves to disabled", () => {
    expect(smsStartupWarning("disabled", "local")).toMatch(/NUXT_SMS_PROVIDER=mock/);
    expect(smsStartupWarning("disabled", "test")).toMatch(/cannot send/i);
    expect(smsStartupWarning("mock", "local")).toBeNull();
    expect(smsStartupWarning("disabled", "staging")).toBeNull();
    expect(smsStartupWarning("disabled", "production")).toBeNull();
  });

  it("never contains secrets or phone numbers", () => {
    expect(smsStartupWarning("disabled", "local")).not.toMatch(/\+98|09\d{9}|token|secret/i);
  });
});
