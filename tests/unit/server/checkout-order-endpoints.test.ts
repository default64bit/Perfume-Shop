// @vitest-environment node
import { createApp, createRouter, toWebHandler } from "h3";
import { describe, expect, it, vi } from "vitest";
import apiErrorHandler from "../../../server/error-handler";
import { createCheckoutHandlers } from "../../../server/services/checkout.handlers";
import type { ResolvedSession } from "../../../server/services/session.service";
import { DomainError, orderOpenLimit, quoteStale } from "../../../server/utils/domain-errors";
import type { CheckoutOrderRequest, OrderCreatedResponse } from "../../../shared/schemas/checkout-order";
import type { PaymentOutcomeResponse } from "../../../shared/schemas/payment-outcome";

const U = "0190a000-0000-7000-8000-000000000001";
const P = "0190a000-0000-7000-8000-0000000000aa";
const O = "0190a000-0000-7000-8000-0000000000cc";
const session = (): ResolvedSession => ({ sessionId: "s", userId: U, isAdmin: false, isSuper: false, permissions: [], givenName: null, familyName: null });
const body = (): CheckoutOrderRequest => ({
  lines: [{ perfumeId: P, sizeMl: 50, quantity: 1, lastSeenPriceToman: 1 }],
  addressId: P,
  givenName: "Sara",
  familyName: "Rad",
  giftWrap: false,
  locale: "en",
  token: "abc",
});
const created: OrderCreatedResponse = { orderId: O, orderNumber: 100001, status: "paid" };
const outcome = { outcome: "paid", orderNumber: 100001 } as PaymentOutcomeResponse;

function setup(resolved: ResolvedSession | null = session()) {
  const api = {
    quote: vi.fn(),
    placeOrder: vi.fn(async (_userId: string, _input: CheckoutOrderRequest, _correlationId?: string) => ({ replay: false, order: created })),
    paymentOutcome: vi.fn(async (_userId: string, _orderId: string) => outcome),
    continuePayment: vi.fn(async (_userId: string, _orderId: string) => ({ redirectUrl: "https://bank.test/pay/A1" })),
    cancelOrder: vi.fn(async (_userId: string, _orderId: string, _correlationId?: string) => undefined),
  };
  const handlers = createCheckoutHandlers({ resolveSession: async () => resolved, checkout: api });
  const app = createApp({ onError: async (error, event) => void (await apiErrorHandler(error, event)) });
  const router = createRouter();
  router.post("/api/v1/me/orders", handlers.placeOrder);
  router.get("/api/v1/me/orders/:id/payment-outcome", handlers.paymentOutcome);
  router.post("/api/v1/me/orders/:id/payment/redirect", handlers.continuePayment);
  router.post("/api/v1/me/orders/:id/cancel", handlers.cancelOrder);
  app.use(router);
  const web = toWebHandler(app);
  return {
    api,
    post: (payload: unknown) => web(new Request("http://x/api/v1/me/orders", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) })),
    outcome: (id: string) => web(new Request(`http://x/api/v1/me/orders/${id}/payment-outcome`)),
    again: (id: string) => web(new Request(`http://x/api/v1/me/orders/${id}/payment/redirect`, { method: "POST" })),
    cancel: (id: string) => web(new Request(`http://x/api/v1/me/orders/${id}/cancel`, { method: "POST" })),
  };
}

describe("POST /api/v1/me/orders", () => {
  it("answers a guest with 401 and places nothing", async () => {
    const { api, post } = setup(null);
    const res = await post(body());
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(api.placeOrder).not.toHaveBeenCalled();
  });

  it("answers 201 with the order for a new placement, no-store, for the session's user", async () => {
    const { api, post } = setup();
    const res = await post(body());
    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual(created);
    expect(api.placeOrder).toHaveBeenCalledWith(U, body(), undefined);
  });

  it("answers 200 with the same order for the replay of a used token", async () => {
    const { api, post } = setup();
    api.placeOrder.mockResolvedValueOnce({ replay: true, order: created });
    const res = await post(body());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(created);
  });

  it("refuses a body without a token, with client prices or totals, or with another user's id", async () => {
    const { api, post } = setup();
    const { token: _token, ...noToken } = body();
    for (const bad of [noToken, { ...body(), payableTotalToman: 1 }, { ...body(), userId: U }, { ...body(), token: "" }, { ...body(), lines: [{ ...body().lines[0], unitPriceToman: 1 }] }]) {
      const res = await post(bad);
      expect(res.status).toBe(400);
      expect((await res.json()).data.code).toBe("validation_failed");
    }
    expect(api.placeOrder).not.toHaveBeenCalled();
  });

  it("passes the stale answer with its fresh quote, and the limit errors, through in the standard shape", async () => {
    const { api, post } = setup();
    api.placeOrder.mockRejectedValueOnce(quoteStale({ payableTotalToman: 5, token: "fresh" }));
    const stale = await post(body());
    expect(stale.status).toBe(409);
    expect((await stale.json()).data).toEqual({ code: "quote_stale", current: { payableTotalToman: 5, token: "fresh" } });
    api.placeOrder.mockRejectedValueOnce(orderOpenLimit());
    expect((await (await post(body())).json()).data.code).toBe("order_open_limit");
    api.placeOrder.mockRejectedValueOnce(new DomainError(429, "Too Many Requests", "order_rate_limited", { retryAfter: 90 }));
    const limited = await post(body());
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("90");
  });
});

describe("GET /api/v1/me/orders/{id}/payment-outcome", () => {
  it("answers a guest with 401 and reads nothing", async () => {
    const { api, outcome: read } = setup(null);
    expect((await read(O)).status).toBe(401);
    expect(api.paymentOutcome).not.toHaveBeenCalled();
  });

  it("reads the session user's order, no-store", async () => {
    const { api, outcome: read } = setup();
    const res = await read(O);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual(outcome);
    expect(api.paymentOutcome).toHaveBeenCalledWith(U, O);
  });

  it("answers anything that is not an order id, and an order the service does not find, with 404", async () => {
    const { api, outcome: read } = setup();
    expect((await read("not-an-id")).status).toBe(404);
    expect(api.paymentOutcome).not.toHaveBeenCalled();
    api.paymentOutcome.mockRejectedValueOnce(new DomainError(404, "Not Found", "order_not_found"));
    const res = await read(O);
    expect(res.status).toBe(404);
    expect((await res.json()).data.code).toBe("order_not_found");
  });
});

describe("POST /api/v1/me/orders/{id}/payment/redirect", () => {
  it("answers a guest with 401 and starts nothing", async () => {
    const { api, again } = setup(null);
    expect((await again(O)).status).toBe(401);
    expect(api.continuePayment).not.toHaveBeenCalled();
  });

  it("starts another redirect for the session user's order, no-store", async () => {
    const { api, again } = setup();
    const res = await again(O);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual({ redirectUrl: "https://bank.test/pay/A1" });
    expect(api.continuePayment).toHaveBeenCalledWith(U, O);
  });

  it("answers anything that is not an order id with 404 and passes the service's refusals through", async () => {
    const { api, again } = setup();
    expect((await again("nope")).status).toBe(404);
    expect(api.continuePayment).not.toHaveBeenCalled();
    api.continuePayment.mockRejectedValueOnce(new DomainError(409, "Conflict", "order_redirect_limit"));
    const limited = await again(O);
    expect(limited.status).toBe(409);
    expect((await limited.json()).data.code).toBe("order_redirect_limit");
  });
});

describe("POST /api/v1/me/orders/{id}/cancel", () => {
  it("answers a guest with 401 and cancels nothing", async () => {
    const { api, cancel } = setup(null);
    expect((await cancel(O)).status).toBe(401);
    expect(api.cancelOrder).not.toHaveBeenCalled();
  });

  it("cancels the session user's order, no-store", async () => {
    const { api, cancel } = setup();
    const res = await cancel(O);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual({ status: "cancelled" });
    expect(api.cancelOrder).toHaveBeenCalledWith(U, O, undefined);
  });

  it("answers anything that is not an order id with 404 and passes the service's refusals through", async () => {
    const { api, cancel } = setup();
    expect((await cancel("nope")).status).toBe(404);
    expect(api.cancelOrder).not.toHaveBeenCalled();
    for (const code of ["payment_in_progress", "order_not_cancellable"]) {
      api.cancelOrder.mockRejectedValueOnce(new DomainError(409, "Conflict", code));
      const refused = await cancel(O);
      expect(refused.status).toBe(409);
      expect((await refused.json()).data.code).toBe(code);
    }
    api.cancelOrder.mockRejectedValueOnce(new DomainError(404, "Not Found", "order_not_found"));
    expect((await cancel(O)).status).toBe(404);
  });
});
