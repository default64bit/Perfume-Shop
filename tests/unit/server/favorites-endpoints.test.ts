// @vitest-environment node
import { createApp, createRouter, toWebHandler } from "h3";
import { describe, expect, it, vi } from "vitest";
import apiErrorHandler from "../../../server/error-handler";
import { createFavoriteHandlers } from "../../../server/services/favorites.handlers";
import { DomainError } from "../../../server/utils/domain-errors";
import type { ResolvedSession } from "../../../server/services/session.service";

const U = "0190a000-0000-7000-8000-000000000001";
const P1 = "0190a000-0000-7000-8000-0000000000a1";
const P2 = "0190a000-0000-7000-8000-0000000000a2";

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
  const favorites = {
    add: vi.fn(async (_userId: string, _perfumeId: string) => undefined),
    remove: vi.fn(async (_userId: string, _perfumeId: string) => undefined),
    among: vi.fn(async (_userId: string, ids: string[]) => ids.slice(0, 1)),
    items: vi.fn(async (_userId: string, _cursor: string | undefined) => ({ items: [], nextCursor: null as string | null })),
  };
  const handlers = createFavoriteHandlers({ resolveSession: async () => resolved, favorites });
  const app = createApp({ onError: async (error, event) => void (await apiErrorHandler(error, event)) });
  const router = createRouter();
  router.get("/api/v1/me/favorites", handlers.lookup);
  router.get("/api/v1/me/favorites/items", handlers.items);
  router.put("/api/v1/me/favorites/:perfumeId", handlers.add);
  router.delete("/api/v1/me/favorites/:perfumeId", handlers.remove);
  app.use(router);
  const web = toWebHandler(app);
  const call = (method: string, path: string) => web(new Request(`http://x${path}`, { method }));
  return { favorites, call };
}

describe("favorites endpoints", () => {
  it.each([
    ["GET", `/api/v1/me/favorites?ids=${P1}`],
    ["GET", "/api/v1/me/favorites/items"],
    ["PUT", `/api/v1/me/favorites/${P1}`],
    ["DELETE", `/api/v1/me/favorites/${P1}`],
  ])("answer a guest %s with 401 and touch no data", async (method, path) => {
    const { favorites, call } = setup(null);
    const res = await call(method, path);
    expect(res.status).toBe(401);
    expect(favorites.add).not.toHaveBeenCalled();
    expect(favorites.remove).not.toHaveBeenCalled();
    expect(favorites.among).not.toHaveBeenCalled();
    expect(favorites.items).not.toHaveBeenCalled();
  });

  it("looks up favorites for the signed-in user only, never cacheable", async () => {
    const { favorites, call } = setup();
    const res = await call("GET", `/api/v1/me/favorites?ids=${P1},${P2}`);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual({ favoriteIds: [P1] });
    expect(favorites.among).toHaveBeenCalledWith(U, [P1, P2]);
  });

  it("deduplicates ids and rejects missing, malformed and oversize lists with 400", async () => {
    const { favorites, call } = setup();
    await call("GET", `/api/v1/me/favorites?ids=${P1},${P1}`);
    expect(favorites.among).toHaveBeenCalledWith(U, [P1]);
    favorites.among.mockClear();
    const many = Array.from({ length: 25 }, (_, i) => `0190a000-0000-7000-8000-${String(i).padStart(12, "0")}`).join(",");
    for (const qs of ["", "?ids=", "?ids=not-a-uuid", `?ids=${many}`]) {
      expect((await call("GET", `/api/v1/me/favorites${qs}`)).status).toBe(400);
    }
    expect(favorites.among).not.toHaveBeenCalled();
    const ok24 = Array.from({ length: 24 }, (_, i) => `0190a000-0000-7000-8000-${String(i).padStart(12, "0")}`).join(",");
    expect((await call("GET", `/api/v1/me/favorites?ids=${ok24}`)).status).toBe(200);
  });

  it("saves and removes a favorite for the session's user with 204 and no body", async () => {
    const { favorites, call } = setup();
    const put = await call("PUT", `/api/v1/me/favorites/${P1}`);
    expect(put.status).toBe(204);
    expect(put.headers.get("cache-control")).toBe("private, no-store");
    expect(favorites.add).toHaveBeenCalledWith(U, P1);
    const del = await call("DELETE", `/api/v1/me/favorites/${P2}`);
    expect(del.status).toBe(204);
    expect(favorites.remove).toHaveBeenCalledWith(U, P2);
  });

  it("rejects a malformed perfume id with 400 before touching data", async () => {
    const { favorites, call } = setup();
    expect((await call("PUT", "/api/v1/me/favorites/not-a-uuid")).status).toBe(400);
    expect(favorites.add).not.toHaveBeenCalled();
  });

  it("passes a not-found refusal for an unpublished perfume through as 404 with its code", async () => {
    const { favorites, call } = setup();
    favorites.add.mockRejectedValueOnce(new DomainError(404, "Not Found", "perfume_not_found"));
    const res = await call("PUT", `/api/v1/me/favorites/${P1}`);
    expect(res.status).toBe(404);
    expect(JSON.stringify(await res.json())).toContain("perfume_not_found");
  });

  it("reads the Favorites page for the session user only, passing nothing but the cursor, never cacheable", async () => {
    const { favorites, call } = setup();
    const res = await call("GET", "/api/v1/me/favorites/items?userId=someone-else&limit=999");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual({ items: [], nextCursor: null });
    expect(favorites.items).toHaveBeenCalledWith(U, undefined);
    await call("GET", "/api/v1/me/favorites/items?cursor=abc_DEF-123");
    expect(favorites.items).toHaveBeenLastCalledWith(U, "abc_DEF-123");
  });

  it("answers a malformed items cursor with 400 naming the cursor, and passes the service's own rejection through", async () => {
    const { favorites, call } = setup();
    for (const cursor of ["has space", "a".repeat(2000)]) {
      const res = await call("GET", `/api/v1/me/favorites/items?cursor=${cursor}`);
      expect(res.status, cursor).toBe(400);
      expect((await res.json()).data.fieldErrors.cursor).toBeDefined();
    }
    expect(favorites.items).not.toHaveBeenCalled();
    favorites.items.mockRejectedValueOnce(new DomainError(400, "Bad Request", "validation_failed", { fieldErrors: { cursor: ["invalid"] } }));
    expect((await call("GET", "/api/v1/me/favorites/items?cursor=bm9wZQ")).status).toBe(400);
  });

  it("keeps the ids lookup working beside the items route", async () => {
    const { favorites, call } = setup();
    expect((await call("GET", `/api/v1/me/favorites?ids=${P1}`)).status).toBe(200);
    expect(favorites.among).toHaveBeenCalledWith(U, [P1]);
    expect(favorites.items).not.toHaveBeenCalled();
  });
});
