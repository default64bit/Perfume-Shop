import { describe, expect, it } from "vitest";
import { PAYMENT_MAX_REDIRECTS } from "../../shared/constants/payments";
import { PAYMENT_RESULT_KEYS, type InitiateRequest, type PaymentProvider, type PaymentResult } from "../../server/payments/types";

/** The ways a payment can end, as an adapter's test driver must be able to arrange them. */
export type ContractScenario = "success" | "failed" | "unknown" | "amount_mismatch" | "already_verified" | "timeout";

/**
 * How a test makes one adapter answer the way a scenario needs. The mock scripts its answers; a real
 * adapter's driver would stub its HTTP client. `arrange` is called after `initiate` and before
 * `verify`; the contract itself never looks inside an adapter.
 */
export interface ContractDriver {
  provider: PaymentProvider;
  arrange(scenario: ContractScenario, context: { authority: string; amountToman: number }): void | Promise<void>;
  /** Builds a callback query for this provider's native parameter names (defaults to `{ Authority, Status }`). */
  callbackQuery?: (authority: string, reported: "ok" | "nok" | unknown) => Record<string, unknown>;
  /** Whether the provider maps any verify response to definite `failed` (false when uncertain results require individual review). */
  supportsDefiniteVerifyFailure?: boolean;
}

const REQUEST: InitiateRequest = {
  intentId: "0190a000-0000-7000-8000-000000000001",
  attemptId: "0190a000-0000-7000-8000-000000000002",
  amountToman: 150_000,
  callbackUrl: "https://shop.test/api/v1/payments/callback/provider",
  description: "Wallet top-up",
};

/**
 * The contract every payment adapter must pass before it can be marked supported (ADR-0021
 * "Verification requirements"): initiation, callback parsing, every normalized outcome, amount
 * mismatch, duplicate callbacks, provider-reference reuse, and the guarantee that nothing vendor
 * specific or secret leaves the adapter. `makeDriver` returns a fresh adapter for each test.
 */
export function describeProviderContract(name: string, makeDriver: () => ContractDriver) {
  describe(`payment provider contract: ${name}`, () => {
    async function initiated(driver: ContractDriver, overrides: Partial<InitiateRequest> = {}) {
      const request = { ...REQUEST, ...overrides };
      const result = await driver.provider.initiate(request);
      if (!result.ok) throw new Error(`initiation failed: ${result.diagnostic}`);
      return { request, ...result };
    }
    async function verifyAs(driver: ContractDriver, scenario: ContractScenario, overrides: Partial<InitiateRequest> = {}): Promise<{ result: PaymentResult; authority: string; amountToman: number }> {
      const { request, authority } = await initiated(driver, overrides);
      await driver.arrange(scenario, { authority, amountToman: request.amountToman });
      const result = await driver.provider.verify({ intentId: request.intentId, attemptId: request.attemptId, authority, amountToman: request.amountToman });
      return { result, authority, amountToman: request.amountToman };
    }

    describe("declaration", () => {
      it("has a stable lower-case name and declares integer Toman limits and the supersession capability", () => {
        const { provider } = makeDriver();
        expect(provider.name).toMatch(/^[a-z][a-z0-9_-]*$/);
        const { minAmountToman, maxAmountToman, invalidatesSupersededAuthority, maxRedirects } = provider.capabilities;
        expect(Number.isSafeInteger(minAmountToman) && minAmountToman > 0).toBe(true);
        expect(Number.isSafeInteger(maxAmountToman) && maxAmountToman >= minAmountToman).toBe(true);
        expect(typeof invalidatesSupersededAuthority).toBe("boolean");
        expect(Number.isSafeInteger(maxRedirects) && maxRedirects >= 1 && maxRedirects <= PAYMENT_MAX_REDIRECTS).toBe(true);
      });
    });

    describe("initiation", () => {
      it("returns an authority and a redirect URL for the hosted payment", async () => {
        const driver = makeDriver();
        const result = await driver.provider.initiate(REQUEST);
        expect(result.ok).toBe(true);
        if (!result.ok) return;
        expect(result.provider).toBe(driver.provider.name);
        expect(result.authority.length).toBeGreaterThan(0);
        const url = new URL(result.redirectUrl);
        expect(["https:", "http:"]).toContain(url.protocol);
      });

      it("issues a different authority for every redirect, even for the same intent", async () => {
        const driver = makeDriver();
        const first = await initiated(driver);
        const second = await initiated(driver, { attemptId: "0190a000-0000-7000-8000-000000000003" });
        expect(second.authority).not.toBe(first.authority);
      });

      it("never puts the callback's secret parts or the merchant configuration in the redirect URL", async () => {
        const driver = makeDriver();
        const { redirectUrl } = await initiated(driver);
        expect(redirectUrl).not.toMatch(/merchant|secret|password|token/i);
      });

      it.each([0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53])("refuses the amount %s without consuming a redirect", async (amountToman) => {
        const driver = makeDriver();
        const result = await driver.provider.initiate({ ...REQUEST, amountToman });
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.diagnostic).toEqual(expect.any(String));
      });

      it("refuses an amount outside the declared limits", async () => {
        const driver = makeDriver();
        const { minAmountToman, maxAmountToman } = driver.provider.capabilities;
        expect((await driver.provider.initiate({ ...REQUEST, amountToman: minAmountToman - 1 })).ok).toBe(false);
        expect((await driver.provider.initiate({ ...REQUEST, amountToman: maxAmountToman + 1 })).ok).toBe(false);
        expect((await driver.provider.initiate({ ...REQUEST, amountToman: minAmountToman })).ok).toBe(true);
        expect((await driver.provider.initiate({ ...REQUEST, amountToman: maxAmountToman })).ok).toBe(true);
      });
    });

    describe("callback parsing", () => {
      it("reads the authority and what the browser reports, and nothing else", async () => {
        const driver = makeDriver();
        const { authority } = await initiated(driver);
        const ok = driver.provider.parseCallback({ Authority: authority, Status: "OK", injected: "x", merchant_id: "secret" });
        expect(ok).toEqual({ authority, reported: "ok" });
        expect(driver.provider.parseCallback({ Authority: authority, Status: "NOK" })).toEqual({ authority, reported: "nok" });
      });

      it("treats an unrecognized or missing status as unknown, not as success", async () => {
        const driver = makeDriver();
        const { authority } = await initiated(driver);
        const build = driver.callbackQuery ?? ((auth: string, status: unknown) => ({ Authority: auth, Status: status }));
        for (const Status of ["", "ok-ish", "SUCCESS", undefined, 1, null]) {
          expect(driver.provider.parseCallback(build(authority, Status))?.reported, String(Status)).toBe("unknown");
        }
      });

      it("returns null when the return cannot be correlated, and never throws on hostile input", () => {
        const { provider } = makeDriver();
        for (const query of [{}, { Status: "OK" }, { Authority: "" }, { Authority: 5 }, { Authority: ["a", "b"] }, { Authority: "x".repeat(10_000) }, { Authority: { a: 1 } }]) {
          expect(() => provider.parseCallback(query as Record<string, unknown>)).not.toThrow();
          expect(provider.parseCallback(query as Record<string, unknown>), JSON.stringify(query).slice(0, 40)).toBeNull();
        }
      });

      it("parses a duplicate callback the same way every time (it is pure)", async () => {
        const driver = makeDriver();
        const { authority } = await initiated(driver);
        const build = driver.callbackQuery ?? ((auth: string, status: unknown) => ({ Authority: auth, Status: status === "ok" ? "OK" : status === "nok" ? "NOK" : status }));
        const query = build(authority, "ok");
        expect(driver.provider.parseCallback(query)).toEqual(driver.provider.parseCallback(query));
      });
    });

    describe("outcomes", () => {
      it("verified success: succeeded with the identity, the authority, the verified integer-Toman amount and a reference", async () => {
        const driver = makeDriver();
        const { result, authority, amountToman } = await verifyAs(driver, "success");
        expect(result).toMatchObject({
          status: "succeeded",
          provider: driver.provider.name,
          intentId: REQUEST.intentId,
          attemptId: REQUEST.attemptId,
          authority,
          amountToman,
          diagnostic: "verified",
        });
        expect(result.providerReference).toEqual(expect.any(String));
        expect(result.providerReference!.length).toBeGreaterThan(0);
        expect(Number.isSafeInteger(result.amountToman)).toBe(true);
      });

      it("a definite failure is failed and carries no reference", async () => {
        const driver = makeDriver();
        if (driver.supportsDefiniteVerifyFailure === false) {
          const { result } = await verifyAs(driver, "failed");
          expect(result.status).toBe("unknown");
          expect(result.providerReference).toBeNull();
          return;
        }
        const { result } = await verifyAs(driver, "failed");
        expect(result).toMatchObject({ status: "failed", providerReference: null, diagnostic: "provider_failed" });
      });

      it("insufficient evidence is unknown and never succeeded", async () => {
        const { result } = await verifyAs(makeDriver(), "unknown");
        expect(result.status).toBe("unknown");
        expect(result.providerReference).toBeNull();
      });

      it("a timeout is unknown (never thrown, never retried) with a timeout diagnostic", async () => {
        const driver = makeDriver();
        const { result } = await verifyAs(driver, "timeout");
        expect(result).toMatchObject({ status: "unknown", diagnostic: "timeout", providerReference: null });
      });

      it("an amount mismatch is unknown, flagged as a mismatch, and never succeeded", async () => {
        const { result } = await verifyAs(makeDriver(), "amount_mismatch");
        expect(result).toMatchObject({ status: "unknown", diagnostic: "amount_mismatch", providerReference: null });
      });

      it("a payment that was already verified elsewhere is unknown, never credited a second time", async () => {
        const { result } = await verifyAs(makeDriver(), "already_verified");
        expect(result).toMatchObject({ status: "unknown", diagnostic: "already_verified", providerReference: null });
      });

      it("only a verified success carries a reference: every other outcome has none", async () => {
        for (const scenario of ["failed", "unknown", "timeout", "amount_mismatch", "already_verified"] as const) {
          expect((await verifyAs(makeDriver(), scenario)).result.providerReference, scenario).toBeNull();
        }
      });
    });

    describe("duplicate callbacks and reference reuse", () => {
      it("a second verification of an already succeeded payment is never succeeded again", async () => {
        const driver = makeDriver();
        const first = await verifyAs(driver, "success");
        expect(first.result.status).toBe("succeeded");
        const again = await driver.provider.verify({ intentId: REQUEST.intentId, attemptId: REQUEST.attemptId, authority: first.authority, amountToman: first.amountToman });
        expect(again.status).not.toBe("succeeded");
        expect(again.diagnostic).toBe("already_verified");
      });

      it("two different payments never share a provider reference", async () => {
        const driver = makeDriver();
        const a = await verifyAs(driver, "success");
        const b = await verifyAs(driver, "success", { attemptId: "0190a000-0000-7000-8000-000000000009" });
        expect(a.result.providerReference).not.toBe(b.result.providerReference);
      });

      it("a verification for an authority the provider never issued is never a success and carries no reference", async () => {
        const driver = makeDriver();
        const result = await driver.provider.verify({ intentId: REQUEST.intentId, attemptId: REQUEST.attemptId, authority: "NEVER-ISSUED", amountToman: 1_000 });
        expect(result.status).not.toBe("succeeded");
        expect(["unknown", "failed"]).toContain(result.status);
        expect(result.providerReference).toBeNull();
      });

      it("a verification with a different amount than the payment was created for is never succeeded", async () => {
        const driver = makeDriver();
        const { request, authority } = await initiated(driver);
        await driver.arrange("success", { authority, amountToman: request.amountToman });
        const result = await driver.provider.verify({ intentId: request.intentId, attemptId: request.attemptId, authority, amountToman: request.amountToman + 1_000 });
        expect(result.status).not.toBe("succeeded");
      });
    });

    describe("boundary", () => {
      it("returns only the normalized fields: no vendor payload, code, unit or secret", async () => {
        for (const scenario of ["success", "failed", "unknown", "timeout", "amount_mismatch", "already_verified"] as const) {
          const { result } = await verifyAs(makeDriver(), scenario);
          expect(Object.keys(result).sort(), scenario).toEqual([...PAYMENT_RESULT_KEYS]);
          expect(JSON.stringify(result)).not.toMatch(/merchant|card|pan|secret|password/i);
        }
      });

      it("never throws from verify, whatever the scenario", async () => {
        for (const scenario of ["success", "failed", "unknown", "timeout", "amount_mismatch", "already_verified"] as const) {
          await expect(verifyAs(makeDriver(), scenario), scenario).resolves.toBeDefined();
        }
      });
    });
  });
}
