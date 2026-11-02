// @vitest-environment node
import { createApp, createRouter, toWebHandler } from "h3";
import { describe, expect, it, vi } from "vitest";
import apiErrorHandler from "../../../server/error-handler";
import { createAddressHandlers } from "../../../server/services/addresses.handlers";
import type { ResolvedSession } from "../../../server/services/session.service";
import { DomainError } from "../../../server/utils/domain-errors";

const U = "0190a000-0000-7000-8000-000000000001";
const A = "0190a000-0000-7000-8000-0000000000a1";
const session = (): ResolvedSession => ({ sessionId: "s", userId: U, isAdmin: false, isSuper: false, permissions: [], givenName: null, familyName: null });
const stored = { id: A, label: null, province: "tehran", city: "Tehran", postalCode: "1234567890", addressText: "Street 1", recipientPhone: "+989121112233", isDefault: true, createdAt: "2026-10-23T12:00:00.000Z" };
const body = { province: "tehran", city: "Tehran", postalCode: "۱۲۳۴۵۶۷۸۹۰", addressText: "Street 1", recipientPhone: "0912 111 2233" };

function setup(resolved: ResolvedSession | null = session()) {
  const addresses = {
    list: vi.fn(async (_userId: string) => ({ items: [stored] })),
    create: vi.fn(async (_userId: string, _input: unknown) => stored),
    update: vi.fn(async (_userId: string, _id: string, _input: unknown) => stored),
    setDefault: vi.fn(async (_userId: string, _id: string) => stored),
    remove: vi.fn(async (_userId: string, _id: string) => undefined),
  };
  const handlers = createAddressHandlers({ resolveSession: async () => resolved, addresses });
  const app = createApp({ onError: async (error, event) => void (await apiErrorHandler(error, event)) });
  const router = createRouter();
  router.get("/api/v1/me/addresses", handlers.list);
  router.post("/api/v1/me/addresses", handlers.create);
  router.patch("/api/v1/me/addresses/:id", handlers.update);
  router.put("/api/v1/me/addresses/:id/default", handlers.setDefault);
  router.delete("/api/v1/me/addresses/:id", handlers.remove);
  app.use(router);
  const web = toWebHandler(app);
  const call = (method: string, path: string, payload?: unknown) =>
    web(new Request(`http://x${path}`, { method, headers: { "content-type": "application/json" }, body: payload === undefined ? undefined : JSON.stringify(payload) }));
  return { addresses, call };
}

const ROUTES: Array<[string, string, unknown]> = [
  ["GET", "/api/v1/me/addresses", undefined],
  ["POST", "/api/v1/me/addresses", body],
  ["PATCH", `/api/v1/me/addresses/${A}`, { city: "Karaj" }],
  ["PUT", `/api/v1/me/addresses/${A}/default`, undefined],
  ["DELETE", `/api/v1/me/addresses/${A}`, undefined],
];

describe("address endpoints", () => {
  it.each(ROUTES)("answer a guest %s %s with 401, private and no-store, and touch no data", async (method, path, payload) => {
    const { addresses, call } = setup(null);
    const res = await call(method, path, payload);
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect((await res.json()).data.code).toBe("unauthenticated");
    for (const fn of Object.values(addresses)) expect(fn).not.toHaveBeenCalled();
  });

  it.each(ROUTES)("send private, no-store on %s %s", async (method, path, payload) => {
    const { call } = setup();
    expect((await call(method, path, payload)).headers.get("cache-control")).toBe("private, no-store");
  });

  it("lists the session user's addresses", async () => {
    const { addresses, call } = setup();
    const res = await call("GET", "/api/v1/me/addresses?userId=someone-else");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ items: [stored] });
    expect(addresses.list).toHaveBeenCalledWith(U);
  });

  it("creates with 201 for the session user, handing the service the cleaned values", async () => {
    const { addresses, call } = setup();
    const res = await call("POST", "/api/v1/me/addresses", { ...body, userId: undefined });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual(stored);
    expect(addresses.create).toHaveBeenCalledWith(U, { label: null, province: "tehran", city: "Tehran", postalCode: "1234567890", addressText: "Street 1", recipientPhone: "+989121112233" });
  });

  it.each([
    [{ ...body, recipientPhone: "02112345678" }, "recipientPhone", "invalid_phone"],
    [{ ...body, postalCode: "123" }, "postalCode", "invalid_postal_code"],
    [{ ...body, province: "" }, "province", "required"],
    [{ ...body, province: "Tehran" }, "province", "invalid"],
    [{ ...body, province: "تهران" }, "province", "invalid"],
    [{ ...body, city: "c".repeat(61) }, "city", "too_long"],
    [{ ...body, label: "l".repeat(31) }, "label", "too_long"],
    [{ ...body, addressText: "t".repeat(301) }, "addressText", "too_long"],
  ])("rejects an invalid address with 400 naming the field", async (payload, field, message) => {
    const { addresses, call } = setup();
    const res = await call("POST", "/api/v1/me/addresses", payload);
    expect(res.status).toBe(400);
    const data = (await res.json()).data;
    expect(data.code).toBe("validation_failed");
    expect(data.fieldErrors[field]).toContain(message);
    expect(addresses.create).not.toHaveBeenCalled();
  });

  it("refuses the default flag and an owner in a create or update body", async () => {
    const { addresses, call } = setup();
    expect((await call("POST", "/api/v1/me/addresses", { ...body, isDefault: true })).status).toBe(400);
    expect((await call("PATCH", `/api/v1/me/addresses/${A}`, { isDefault: true })).status).toBe(400);
    expect((await call("PATCH", `/api/v1/me/addresses/${A}`, { city: "Karaj", userId: "x" })).status).toBe(400);
    expect((await call("PATCH", `/api/v1/me/addresses/${A}`, {})).status).toBe(400);
    expect(addresses.create).not.toHaveBeenCalled();
    expect(addresses.update).not.toHaveBeenCalled();
  });

  it("updates, sets the default and deletes the addressed row for the session user", async () => {
    const { addresses, call } = setup();
    expect((await call("PATCH", `/api/v1/me/addresses/${A}`, { city: " Karaj ", label: null })).status).toBe(200);
    expect(addresses.update).toHaveBeenCalledWith(U, A, { city: "Karaj", label: null });
    expect((await call("PUT", `/api/v1/me/addresses/${A}/default`)).status).toBe(200);
    expect(addresses.setDefault).toHaveBeenCalledWith(U, A);
    const removed = await call("DELETE", `/api/v1/me/addresses/${A}`);
    expect(removed.status).toBe(204);
    expect(addresses.remove).toHaveBeenCalledWith(U, A);
  });

  it("answers 404 for an id that is not an id, without calling the service", async () => {
    const { addresses, call } = setup();
    for (const [method, path] of [["PATCH", "/api/v1/me/addresses/nope"], ["PUT", "/api/v1/me/addresses/nope/default"], ["DELETE", "/api/v1/me/addresses/nope"]] as const) {
      const res = await call(method, path, method === "PATCH" ? { city: "x" } : undefined);
      expect(res.status, path).toBe(404);
      expect((await res.json()).data.code).toBe("address_not_found");
    }
    expect(addresses.update).not.toHaveBeenCalled();
    expect(addresses.remove).not.toHaveBeenCalled();
  });

  it("passes the service's 404 and the cap's 409 through in the standard body", async () => {
    const { addresses, call } = setup();
    addresses.update.mockRejectedValueOnce(new DomainError(404, "Not Found", "address_not_found"));
    expect((await call("PATCH", `/api/v1/me/addresses/${A}`, { city: "x" })).status).toBe(404);
    addresses.create.mockRejectedValueOnce(new DomainError(409, "Conflict", "address_limit_reached"));
    const res = await call("POST", "/api/v1/me/addresses", body);
    expect(res.status).toBe(409);
    expect((await res.json()).data.code).toBe("address_limit_reached");
  });
});
