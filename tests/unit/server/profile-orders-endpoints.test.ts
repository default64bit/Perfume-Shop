// @vitest-environment node
import { createApp, createRouter, toWebHandler } from "h3";
import { describe, expect, it, vi } from "vitest";
import apiErrorHandler from "../../../server/error-handler";
import { createProfileOrdersHandlers } from "../../../server/services/profile-orders.handlers";
import type { ResolvedSession } from "../../../server/services/session.service";
import { DomainError } from "../../../server/utils/domain-errors";
import type { OrderCountsResponse, OrderDetail, OrderListResponse } from "../../../shared/schemas/profile-orders";

const U = "0190a000-0000-7000-8000-000000000001";
const O = "0190a000-0000-7000-8000-0000000000cc";
const session = (): ResolvedSession => ({ sessionId: "s", userId: U, isAdmin: false, isSuper: false, permissions: [], givenName: null, familyName: null });
const page: OrderListResponse = { items: [], nextCursor: null };
const counts: OrderCountsResponse = { total: 3, byState: { pending_payment: 0, paid: 2, processing: 0, shipped: 1, delivered: 0, expired: 0, cancelled: 0, refunded: 0 } };
const order = { id: O, orderNumber: 100007 } as OrderDetail;

function setup(resolved: ResolvedSession | null = session()) {
  const api = {
    list: vi.fn(async (_userId: string, _input: { state?: string; cursor?: string }) => page),
    get: vi.fn(async (_userId: string, _orderId: string) => order),
    counts: vi.fn(async (_userId: string) => counts),
  };
  const handlers = createProfileOrdersHandlers({ resolveSession: async () => resolved, orders: api as never });
  const app = createApp({ onError: async (error, event) => void (await apiErrorHandler(error, event)) });
  const router = createRouter();
  router.get("/api/v1/me/orders", handlers.list);
  router.get("/api/v1/me/orders/counts", handlers.counts);
  router.get("/api/v1/me/orders/:id", handlers.get);
  app.use(router);
  const web = toWebHandler(app);
  return {
    api,
    counts: () => web(new Request("http://x/api/v1/me/orders/counts")),
    list: (query = "") => web(new Request(`http://x/api/v1/me/orders${query}`)),
    get: (id: string) => web(new Request(`http://x/api/v1/me/orders/${id}`)),
  };
}

describe("GET /api/v1/me/orders", () => {
  it("answers a guest with 401 and reads nothing", async () => {
    const { api, list } = setup(null);
    expect((await list()).status).toBe(401);
    expect(api.list).not.toHaveBeenCalled();
  });

  it("lists the session user's orders, no-store, passing only the state and the cursor", async () => {
    const { api, list } = setup();
    const res = await list("?state=paid&cursor=abc_-1&userId=someone-else");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual(page);
    expect(api.list).toHaveBeenCalledWith(U, { state: "paid", cursor: "abc_-1" });
    await list();
    expect(api.list).toHaveBeenLastCalledWith(U, {});
  });

  it("refuses an unknown state and a malformed cursor with 400", async () => {
    const { api, list } = setup();
    expect((await list("?state=shipping")).status).toBe(400);
    expect((await list("?cursor=has space")).status).toBe(400);
    expect(api.list).not.toHaveBeenCalled();
  });

  it("passes the service's own refusal of a cursor through", async () => {
    const { api, list } = setup();
    api.list.mockRejectedValueOnce(new DomainError(400, "Bad Request", "validation_failed"));
    expect((await list("?cursor=abc")).status).toBe(400);
  });
});

describe("GET /api/v1/me/orders/counts", () => {
  it("answers a guest with 401 and reads nothing", async () => {
    const { api, counts: read } = setup(null);
    expect((await read()).status).toBe(401);
    expect(api.counts).not.toHaveBeenCalled();
  });

  it("counts the session user's orders, no-store", async () => {
    const { api, counts: read } = setup();
    const res = await read();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual(counts);
    expect(api.counts).toHaveBeenCalledWith(U);
  });
});

describe("GET /api/v1/me/orders/{id}", () => {
  it("answers a guest with 401 and reads nothing", async () => {
    const { api, get } = setup(null);
    expect((await get(O)).status).toBe(401);
    expect(api.get).not.toHaveBeenCalled();
  });

  it("reads the session user's order, no-store", async () => {
    const { api, get } = setup();
    const res = await get(O);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect((await res.json()).orderNumber).toBe(100007);
    expect(api.get).toHaveBeenCalledWith(U, O);
  });

  it("answers anything that is not an order id, and another user's order, with 404", async () => {
    const { api, get } = setup();
    const bad = await get("nope");
    expect(bad.status).toBe(404);
    expect((await bad.json()).data.code).toBe("order_not_found");
    expect(api.get).not.toHaveBeenCalled();
    api.get.mockRejectedValueOnce(new DomainError(404, "Not Found", "order_not_found"));
    expect((await get(O)).status).toBe(404);
  });
});
