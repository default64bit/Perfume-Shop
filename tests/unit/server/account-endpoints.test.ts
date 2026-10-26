// @vitest-environment node
import { createApp, createRouter, toWebHandler } from "h3";
import { describe, expect, it, vi } from "vitest";
import apiErrorHandler from "../../../server/error-handler";
import { createAccountHandlers } from "../../../server/services/account.handlers";
import type { ResolvedSession } from "../../../server/services/session.service";

const U = "0190a000-0000-7000-8000-000000000001";
const session = (over: Partial<ResolvedSession> = {}): ResolvedSession => ({
  sessionId: "s",
  userId: U,
  isAdmin: false,
  isSuper: false,
  permissions: [],
  givenName: null,
  familyName: null,
  ...over,
});

function setup(resolved: ResolvedSession | null = session()) {
  const account = {
    get: vi.fn(async (_userId: string) => ({ givenName: "Sara", familyName: null as string | null, phone: "+989121112233" })),
    updateNames: vi.fn(async (_userId: string, input: { givenName: string; familyName: string }) => ({ ...input, phone: "+989121112233" })),
  };
  const handlers = createAccountHandlers({ resolveSession: async () => resolved, account });
  const app = createApp({ onError: async (error, event) => void (await apiErrorHandler(error, event)) });
  const router = createRouter();
  router.get("/api/v1/me/account", handlers.get);
  router.patch("/api/v1/me/account", handlers.update);
  app.use(router);
  const web = toWebHandler(app);
  const call = (method: string, body?: unknown, path = "/api/v1/me/account") =>
    web(new Request(`http://x${path}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) }));
  return { account, call };
}

describe("account endpoints", () => {
  it.each([["GET", undefined], ["PATCH", { givenName: "Sara", familyName: "Ahmadi" }]])("answer a guest %s with 401 and touch no data", async (method, body) => {
    const { account, call } = setup(null);
    const res = await call(method, body);
    expect(res.status).toBe(401);
    expect((await res.json()).data.code).toBe("unauthenticated");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(account.get).not.toHaveBeenCalled();
    expect(account.updateNames).not.toHaveBeenCalled();
  });

  it("reads the session user's own account, never cacheable", async () => {
    const { account, call } = setup();
    const res = await call("GET");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual({ givenName: "Sara", familyName: null, phone: "+989121112233" });
    expect(account.get).toHaveBeenCalledWith(U);
  });

  it("saves the cleaned names for the session user, whatever user id the client sends in the query", async () => {
    const { account, call } = setup();
    const res = await call("PATCH", { givenName: "  Sara  ", familyName: "Ahmadi   Nia" }, "/api/v1/me/account?userId=someone-else");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual({ givenName: "Sara", familyName: "Ahmadi Nia", phone: "+989121112233" });
    expect(account.updateNames).toHaveBeenCalledWith(U, { givenName: "Sara", familyName: "Ahmadi Nia" });
  });

  it.each([
    [{ givenName: "", familyName: "Ahmadi" }, "givenName", "required"],
    [{ givenName: "Sara", familyName: "   " }, "familyName", "required"],
    [{ givenName: "Sara" }, "familyName", "required"],
    [{ givenName: "a".repeat(51), familyName: "Ahmadi" }, "givenName", "too_long"],
    [{ givenName: "Sa\u0000ra", familyName: "Ahmadi" }, "givenName", "control_characters"],
  ])("rejects %j with 400 validation_failed naming the field", async (body, field, message) => {
    const { account, call } = setup();
    const res = await call("PATCH", body);
    expect(res.status).toBe(400);
    const data = (await res.json()).data;
    expect(data.code).toBe("validation_failed");
    expect(data.fieldErrors[field]).toContain(message);
    expect(account.updateNames).not.toHaveBeenCalled();
  });

  it.each([{ phone: "+989121112233" }, { userId: "someone-else" }, { isAdmin: true }])("refuses a body carrying %j beside the names", async (extra) => {
    const { account, call } = setup();
    const res = await call("PATCH", { givenName: "Sara", familyName: "Ahmadi", ...extra });
    expect(res.status).toBe(400);
    expect(account.updateNames).not.toHaveBeenCalled();
  });
});
