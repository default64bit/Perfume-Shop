// @vitest-environment node
import { describe, expect, it } from "vitest";
import { createMockGatewayState, createMockPaymentProvider, isMockScenario, MOCK_SCENARIOS, type MockScenario } from "../../../server/payments/mock-provider";
import { describeProviderContract, type ContractScenario } from "../../payments/provider-contract";

const SCRIPT: Record<ContractScenario, MockScenario> = {
  success: "success",
  failed: "failed",
  unknown: "unknown",
  amount_mismatch: "amount_mismatch",
  already_verified: "already_verified",
  timeout: "timeout",
};

// The mock must pass the same contract every adapter must pass.
describeProviderContract("mock", () => {
  const provider = createMockPaymentProvider(createMockGatewayState());
  return { provider, arrange: (scenario, { authority }) => void provider.state.script(authority, SCRIPT[scenario]) };
});

const REQUEST = { intentId: "i1", attemptId: "a1", amountToman: 50_000, callbackUrl: "https://shop.test/api/v1/payments/callback/mock" };

describe("mock payment provider", () => {
  it("scripts every scenario of the issue: success, failed, NOK, unknown, amount mismatch, already verified and timeout", () => {
    expect([...MOCK_SCENARIOS].sort()).toEqual(["already_verified", "amount_mismatch", "failed", "nok", "success", "timeout", "unknown"]);
    expect(isMockScenario("nok")).toBe(true);
    expect(isMockScenario("success; drop table")).toBe(false);
    expect(isMockScenario(undefined)).toBe(false);
  });

  it("succeeds when nobody scripted the payment", async () => {
    const provider = createMockPaymentProvider(createMockGatewayState());
    const issued = await provider.initiate(REQUEST);
    if (!issued.ok) throw new Error("not issued");
    expect((await provider.verify({ ...REQUEST, authority: issued.authority })).status).toBe("succeeded");
  });

  it("answers a NOK ending as a definite failure, should it ever be verified", async () => {
    const provider = createMockPaymentProvider(createMockGatewayState());
    const issued = await provider.initiate(REQUEST);
    if (!issued.ok) throw new Error("not issued");
    provider.state.script(issued.authority, "nok");
    expect(await provider.verify({ ...REQUEST, authority: issued.authority })).toMatchObject({ status: "failed", providerReference: null });
  });

  it("hosts the payment on the callback URL's own origin, at the dev mock gateway path, with a different authority each time", async () => {
    const provider = createMockPaymentProvider(createMockGatewayState());
    const first = await provider.initiate(REQUEST);
    const second = await provider.initiate(REQUEST);
    if (!first.ok || !second.ok) throw new Error("not issued");
    expect(first.redirectUrl).toBe(`https://shop.test/dev/mock-gateway/${first.authority}`);
    expect(first.authority).not.toBe(second.authority);
  });

  it("keeps what the hosted page needs: the callback URL and the amount of an issued payment", async () => {
    const state = createMockGatewayState();
    const provider = createMockPaymentProvider(state);
    const issued = await provider.initiate({ ...REQUEST, description: "Wallet top-up" });
    if (!issued.ok) throw new Error("not issued");
    expect(state.payments.get(issued.authority)).toMatchObject({ callbackUrl: REQUEST.callbackUrl, amountToman: 50_000, description: "Wallet top-up", scenario: null, verified: false });
  });

  it("refuses to script a payment it never issued", () => {
    expect(createMockGatewayState().script("MOCK-404", "success")).toBe(false);
  });

  it("refuses a callback URL that is not a URL, issuing no authority", async () => {
    const state = createMockGatewayState();
    const result = await createMockPaymentProvider(state).initiate({ ...REQUEST, callbackUrl: "not a url" });
    expect(result).toEqual({ ok: false, provider: "mock", diagnostic: "invalid_request" });
    expect(state.payments.size).toBe(0);
  });

  it("does not verify an authority under another intent or attempt", async () => {
    const provider = createMockPaymentProvider(createMockGatewayState());
    const issued = await provider.initiate(REQUEST);
    if (!issued.ok) throw new Error("not issued");
    expect((await provider.verify({ ...REQUEST, intentId: "other", authority: issued.authority })).diagnostic).toBe("unmatched");
    expect((await provider.verify({ ...REQUEST, attemptId: "other", authority: issued.authority })).diagnostic).toBe("unmatched");
    // The right identity still verifies once.
    expect((await provider.verify({ ...REQUEST, authority: issued.authority })).status).toBe("succeeded");
  });

  it("supports a lowered ceiling in capabilities and initiation", async () => {
    const provider = createMockPaymentProvider(createMockGatewayState(), undefined, { maxToman: 50_000 });
    expect(provider.capabilities).toMatchObject({ minAmountToman: 1_000, maxAmountToman: 50_000 });
    for (const bad of [0, 1, 50, 999, 50_001]) {
      expect(await provider.initiate({ ...REQUEST, amountToman: bad })).toEqual({ ok: false, provider: "mock", diagnostic: "invalid_request" });
    }
    expect((await provider.initiate({ ...REQUEST, amountToman: 1_000 })).ok).toBe(true);
    expect((await provider.initiate({ ...REQUEST, amountToman: 50_000 })).ok).toBe(true);
  });
});
