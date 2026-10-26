// @vitest-environment node
import { createApp, createRouter, toWebHandler } from "h3";
import { describe, expect, it, vi } from "vitest";
import apiErrorHandler from "../../../server/error-handler";
import { createCheckoutHandlers } from "../../../server/services/checkout.handlers";
import type { ResolvedSession } from "../../../server/services/session.service";
import { cartLineUnavailable } from "../../../server/utils/domain-errors";
import type { CheckoutQuote, CheckoutQuoteRequest } from "../../../shared/schemas/checkout-quote";

const U = "0190a000-0000-7000-8000-000000000001";
const P = "0190a000-0000-7000-8000-0000000000aa";
const session = (): ResolvedSession => ({ sessionId: "s", userId: U, isAdmin: false, isSuper: false, permissions: [], givenName: null, familyName: null });
const body = (): CheckoutQuoteRequest => ({
  lines: [{ perfumeId: P, sizeMl: 50, quantity: 1, lastSeenPriceToman: 1 }],
  addressId: null,
  givenName: "",
  familyName: "",
  giftWrap: false,
  locale: "en",
});
const quote = { payableTotalToman: 1000, token: null } as unknown as CheckoutQuote;

function setup(resolved: ResolvedSession | null = session()) {
  const api = {
    quote: vi.fn(async (_userId: string, _input: CheckoutQuoteRequest) => quote),
    placeOrder: vi.fn(),
    paymentOutcome: vi.fn(),
    continuePayment: vi.fn(),
  };
  const handlers = createCheckoutHandlers({ resolveSession: async () => resolved, checkout: api });
  const app = createApp({ onError: async (error, event) => void (await apiErrorHandler(error, event)) });
  const router = createRouter();
  router.post("/api/v1/me/checkout/quote", handlers.quote);
  app.use(router);
  const web = toWebHandler(app);
  return { api, post: (payload: unknown) => web(new Request("http://x/api/v1/me/checkout/quote", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) })) };
}

describe("POST /api/v1/me/checkout/quote", () => {
  it("answers a guest with 401, private and no-store, and prices nothing", async () => {
    const { api, post } = setup(null);
    const res = await post(body());
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(api.quote).not.toHaveBeenCalled();
  });

  it("quotes for the session's user, whatever user the body names, with a no-store 200", async () => {
    const { api, post } = setup();
    const res = await post({ ...body(), userId: "someone-else" });
    expect(res.status).toBe(400);
    expect(api.quote).not.toHaveBeenCalled();
    const ok = await post(body());
    expect(ok.status).toBe(200);
    expect(ok.headers.get("cache-control")).toBe("private, no-store");
    expect(await ok.json()).toEqual(quote);
    expect(api.quote).toHaveBeenCalledWith(U, body());
  });

  it("refuses client-supplied prices and totals as an unknown key, and malformed shapes with validation_failed", async () => {
    const { api, post } = setup();
    for (const bad of [{ ...body(), payableTotalToman: 1 }, { ...body(), lines: [{ ...body().lines[0], unitPriceToman: 1 }] }, { ...body(), lines: "x" }, { ...body(), locale: "de" }, { ...body(), giftWrap: "yes" }, { ...body(), addressId: "nope" }]) {
      const res = await post(bad);
      expect(res.status).toBe(400);
      expect((await res.json()).data.code).toBe("validation_failed");
    }
    expect(api.quote).not.toHaveBeenCalled();
  });

  it("passes the service's rejections through in the standard error shape", async () => {
    const { api, post } = setup();
    api.quote.mockRejectedValueOnce(cartLineUnavailable([{ perfumeId: P, sizeMl: 50, status: "archived" }]));
    const res = await post(body());
    expect(res.status).toBe(409);
    expect((await res.json()).data).toEqual({ code: "cart_line_unavailable", current: { lines: [{ perfumeId: P, sizeMl: 50, status: "archived" }] } });
  });
});
