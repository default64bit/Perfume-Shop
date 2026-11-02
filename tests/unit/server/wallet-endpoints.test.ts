// @vitest-environment node
import { createApp, createRouter, toWebHandler } from "h3";
import { describe, expect, it, vi } from "vitest";
import apiErrorHandler from "../../../server/error-handler";
import { createWalletHandlers } from "../../../server/services/wallet.handlers";
import type { ResolvedSession } from "../../../server/services/session.service";
import { DomainError } from "../../../server/utils/domain-errors";

const U = "0190a000-0000-7000-8000-000000000001";
const session = (): ResolvedSession => ({ sessionId: "s", userId: U, isAdmin: false, isSuper: false, permissions: [], givenName: null, familyName: null });
const wallet = { postedBalanceToman: 500_000, heldToman: 200_000, availableToman: 300_000, pendingTopups: [], topupLimits: { minToman: 1000, maxToman: 100_000_000 } };
const page = { items: [], nextCursor: null };

function setup(resolved: ResolvedSession | null = session()) {
  const walletApi = {
    get: vi.fn(async (_userId: string) => wallet),
    transactions: vi.fn(async (_userId: string, _cursor: string | undefined) => page),
  };
  const handlers = createWalletHandlers({ resolveSession: async () => resolved, wallet: walletApi });
  const app = createApp({ onError: async (error, event) => void (await apiErrorHandler(error, event)) });
  const router = createRouter();
  router.get("/api/v1/me/wallet", handlers.get);
  router.get("/api/v1/me/wallet/transactions", handlers.transactions);
  app.use(router);
  const web = toWebHandler(app);
  return { walletApi, call: (path: string) => web(new Request(`http://x${path}`)) };
}

describe("wallet endpoints", () => {
  it.each(["/api/v1/me/wallet", "/api/v1/me/wallet/transactions"])("answer a guest on %s with 401, private and no-store, and read nothing", async (path) => {
    const { walletApi, call } = setup(null);
    const res = await call(path);
    expect(res.status).toBe(401);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect((await res.json()).data.code).toBe("unauthenticated");
    expect(walletApi.get).not.toHaveBeenCalled();
    expect(walletApi.transactions).not.toHaveBeenCalled();
  });

  it("reads the session user's wallet, whatever user the client names", async () => {
    const { walletApi, call } = setup();
    const res = await call(`/api/v1/me/wallet?userId=someone-else&walletId=other`);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual(wallet);
    expect(walletApi.get).toHaveBeenCalledWith(U);
  });

  it("reads the session user's history, passing the cursor and nothing else from the client", async () => {
    const { walletApi, call } = setup();
    const res = await call(`/api/v1/me/wallet/transactions?userId=someone-else&limit=1000`);
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(walletApi.transactions).toHaveBeenCalledWith(U, undefined);
    await call("/api/v1/me/wallet/transactions?cursor=abc_DEF-123");
    expect(walletApi.transactions).toHaveBeenLastCalledWith(U, "abc_DEF-123");
  });

  it("answers a malformed cursor with 400 naming the cursor, and an invalid one the service rejects likewise", async () => {
    const { walletApi, call } = setup();
    for (const cursor of ["has space", "a".repeat(2000), "%00"]) {
      const res = await call(`/api/v1/me/wallet/transactions?cursor=${cursor}`);
      expect(res.status, cursor).toBe(400);
      expect((await res.json()).data.fieldErrors.cursor).toBeDefined();
    }
    expect(walletApi.transactions).not.toHaveBeenCalled();
    walletApi.transactions.mockRejectedValueOnce(new DomainError(400, "Bad Request", "validation_failed", { fieldErrors: { cursor: ["invalid"] } }));
    const res = await call("/api/v1/me/wallet/transactions?cursor=bm9wZQ");
    expect(res.status).toBe(400);
    expect((await res.json()).data.fieldErrors).toEqual({ cursor: ["invalid"] });
  });
});
