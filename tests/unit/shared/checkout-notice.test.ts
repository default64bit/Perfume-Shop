import { describe, expect, it } from "vitest";
import { staleNotice } from "~~/shared/utils/checkout-notice";

const shown = { payableTotalToman: 850_000, walletContributionToman: 300_000, gatewayAmountToman: 550_000 };

describe("the notice after a refused submit", () => {
  it("says the total changed when the payable total differs, whatever the code", () => {
    const fresh = { ...shown, payableTotalToman: 900_000, gatewayAmountToman: 600_000 };
    expect(staleNotice(shown, fresh, "quote_stale")).toEqual({ kind: "totalChanged", totalToman: 900_000 });
    expect(staleNotice(shown, fresh, "quote_expired")).toEqual({ kind: "totalChanged", totalToman: 900_000 });
  });
  it("says the price check timed out, with the unchanged total, for an expired token that changed nothing", () => {
    expect(staleNotice(shown, { ...shown }, "quote_expired")).toEqual({ kind: "timedOut", totalToman: 850_000 });
  });
  it("says the wallet balance changed, with the new bank amount, when only the split moved", () => {
    expect(staleNotice(shown, { ...shown, walletContributionToman: 200_000, gatewayAmountToman: 650_000 }, "quote_stale")).toEqual({ kind: "walletChanged", gatewayToman: 650_000 });
    expect(staleNotice(shown, { ...shown, walletContributionToman: 200_000, gatewayAmountToman: 650_000 }, "quote_expired")).toEqual({ kind: "walletChanged", gatewayToman: 650_000 });
  });
  it("says the wallet now covers everything when no bank amount is left", () => {
    expect(staleNotice(shown, { ...shown, walletContributionToman: 850_000, gatewayAmountToman: 0 }, "quote_stale")).toEqual({ kind: "walletCovers" });
  });
  it("falls back to the total for a stale token whose visible numbers did not change (the cause was not on screen)", () => {
    expect(staleNotice(shown, { ...shown }, "quote_stale")).toEqual({ kind: "totalChanged", totalToman: 850_000 });
  });
  it("treats having nothing on screen yet like a change", () => {
    expect(staleNotice(null, shown, "quote_stale")).toEqual({ kind: "totalChanged", totalToman: 850_000 });
  });
});
