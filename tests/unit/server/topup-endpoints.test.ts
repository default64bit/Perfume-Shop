// @vitest-environment node
import { createApp, createRouter, toWebHandler } from "h3";
import { describe, expect, it, vi } from "vitest";
import apiErrorHandler from "../../../server/error-handler";
import { createTopupHandlers } from "../../../server/services/topups.handlers";
import type { ResolvedSession } from "../../../server/services/session.service";
import { DomainError } from "../../../server/utils/domain-errors";

const U = "0190a000-0000-7000-8000-000000000001";
const T = "0190a000-0000-7000-8000-0000000000a1";
const session = (): ResolvedSession => ({ sessionId: "s", userId: U, isAdmin: false, isSuper: false, permissions: [], givenName: null, familyName: null });

function setup(resolved: ResolvedSession | null = session()) {
  const topups = {
    create: vi.fn(async (_userId: string, _input: { amountToman: number; locale: "fa" | "en" }) => ({ id: T, redirectUrl: "https://gateway.test/pay/1" })),
    continuePayment: vi.fn(async (_userId: string, _id: string) => ({ redirectUrl: "https://gateway.test/pay/2" })),
    result: vi.fn(async (_userId: string, id: string) => ({ id, amountToman: 150_000, outcome: "succeeded" as const })),
  };
  const handlers = createTopupHandlers({ resolveSession: async () => resolved, topups });
  const app = createApp({ onError: async (error, event) => void (await apiErrorHandler(error, event)) });
  const router = createRouter();
  router.post("/api/v1/me/wallet/topups", handlers.create);
  router.post("/api/v1/me/wallet/topups/:id/redirect", handlers.continuePayment);
  router.get("/api/v1/me/wallet/topups/:id", handlers.result);
  app.use(router);
  const web = toWebHandler(app);
  const get = (path: string) => web(new Request(`http://x${path}`));
  const post = (path: string, body?: unknown) => web(new Request(`http://x${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }));
  return { topups, post, get };
}
const CREATE = "/api/v1/me/wallet/topups";
const CONTINUE = `/api/v1/me/wallet/topups/${T}/redirect`;

describe("top-up endpoints", () => {
  it.each([[CREATE, { amountToman: 50_000 }], [CONTINUE, undefined]])("answer a guest on %s with 401, private and no-store, touching nothing", async (path, body) => {
    const { topups, post } = setup(null);
    const res = await post(path, body);
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect((await res.json()).data.code).toBe("unauthenticated");
    expect(topups.create).not.toHaveBeenCalled();
    expect(topups.continuePayment).not.toHaveBeenCalled();
  });

  it("creates for the session user with 201, the redirect URL and nothing about cards, private and no-store", async () => {
    const { topups, post } = setup();
    const res = await post(CREATE, { amountToman: 150_000, locale: "en" });
    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual({ id: T, redirectUrl: "https://gateway.test/pay/1" });
    expect(topups.create).toHaveBeenCalledWith(U, { amountToman: 150_000, locale: "en" });
  });

  it("defaults the locale to Persian and ignores nothing the client could use to name another user", async () => {
    const { topups, post } = setup();
    await post(CREATE, { amountToman: 5_000 });
    expect(topups.create).toHaveBeenCalledWith(U, { amountToman: 5_000, locale: "fa" });
    for (const extra of [{ userId: "x" }, { status: "settled" }, { deadlineAt: "2030-01-01T00:00:00Z" }]) {
      expect((await post(CREATE, { amountToman: 5_000, ...extra })).status).toBe(400);
    }
    expect(topups.create).toHaveBeenCalledTimes(1);
  });

  it.each([{}, { amountToman: 0 }, { amountToman: -1 }, { amountToman: 1.5 }, { amountToman: "100" }, { amountToman: null }, { amountToman: 5_000, locale: "de" }])("rejects the body %j with 400 validation_failed and calls nothing", async (body) => {
    const { topups, post } = setup();
    const res = await post(CREATE, body);
    expect(res.status).toBe(400);
    expect((await res.json()).data.code).toBe("validation_failed");
    expect(topups.create).not.toHaveBeenCalled();
  });

  it("continues for the session user's own id, sending only the redirect URL back", async () => {
    const { topups, post } = setup();
    const res = await post(CONTINUE);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual({ redirectUrl: "https://gateway.test/pay/2" });
    expect(topups.continuePayment).toHaveBeenCalledWith(U, T);
  });

  it("answers 404 for an id that is not an id, without calling the service", async () => {
    const { topups, post } = setup();
    const res = await post("/api/v1/me/wallet/topups/not-an-id/redirect");
    expect(res.status).toBe(404);
    expect((await res.json()).data.code).toBe("topup_not_found");
    expect(topups.continuePayment).not.toHaveBeenCalled();
  });

  it.each([
    [409, "Conflict", "topup_open_limit", {}],
    [429, "Too Many Requests", "topup_rate_limited", { retryAfter: 1800 }],
    [502, "Bad Gateway", "payment_start_failed", {}],
    [503, "Service Unavailable", "payment_unavailable", {}],
  ])("passes %s %s through in the standard body", async (status, message, code, extra) => {
    const { topups, post } = setup();
    topups.create.mockRejectedValueOnce(new DomainError(status, message, code, extra));
    const res = await post(CREATE, { amountToman: 5_000 });
    expect(res.status).toBe(status);
    expect((await res.json()).data).toEqual({ code, ...extra });
    expect(res.headers.get("cache-control")).toBe("private, no-store");
  });

  it.each([
    [404, "Not Found", "topup_not_found"],
    [409, "Conflict", "topup_not_open"],
    [409, "Conflict", "topup_redirect_limit"],
    [502, "Bad Gateway", "payment_start_failed"],
  ])("passes the continue refusal %s %s through", async (status, message, code) => {
    const { topups, post } = setup();
    topups.continuePayment.mockRejectedValueOnce(new DomainError(status, message, code));
    const res = await post(CONTINUE);
    expect(res.status).toBe(status);
    expect((await res.json()).data.code).toBe(code);
  });

  describe("the result endpoint", () => {
    const RESULT = `/api/v1/me/wallet/topups/${T}`;

    it("answers a guest with 401, private and no-store, reading nothing", async () => {
      const { topups, get } = setup(null);
      const res = await get(RESULT);
      expect(res.status).toBe(401);
      expect(res.headers.get("cache-control")).toBe("private, no-store");
      expect(topups.result).not.toHaveBeenCalled();
    });

    it("returns the owner's outcome for the session user and the id, private and no-store", async () => {
      const { topups, get } = setup();
      const res = await get(RESULT);
      expect(res.status).toBe(200);
      expect(res.headers.get("cache-control")).toBe("private, no-store");
      expect(await res.json()).toEqual({ id: T, amountToman: 150_000, outcome: "succeeded" });
      expect(topups.result).toHaveBeenCalledWith(U, T);
    });

    it("answers 404 for an id that is not an id, and passes another user's top-up (404) through", async () => {
      const { topups, get } = setup();
      const bad = await get("/api/v1/me/wallet/topups/not-an-id");
      expect(bad.status).toBe(404);
      expect(topups.result).not.toHaveBeenCalled();
      topups.result.mockRejectedValueOnce(new DomainError(404, "Not Found", "topup_not_found"));
      const other = await get(RESULT);
      expect(other.status).toBe(404);
      expect((await other.json()).data.code).toBe("topup_not_found");
    });
  });
});
