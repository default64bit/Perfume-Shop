// @vitest-environment node
import { createApp, createRouter, toWebHandler } from "h3";
import { describe, expect, it, vi } from "vitest";
import apiErrorHandler from "../../../server/error-handler";
import { createReviewWriteHandlers } from "../../../server/services/reviews-write.handlers";
import type { ResolvedSession } from "../../../server/services/session.service";
import { submitReviewSchema } from "../../../shared/schemas/review-write";

const U = "0190a000-0000-7000-8000-000000000001";
const P = "0190a000-0000-7000-8000-0000000000a1";
const session: ResolvedSession = { sessionId: "s", userId: U, isAdmin: false, isSuper: false, permissions: [], givenName: null, familyName: null };

function setup(resolved: ResolvedSession | null = session) {
  const reviews = {
    state: vi.fn(async () => ({ status: "none" as const })),
    submit: vi.fn(async () => ({ status: "pending" as const })),
  };
  const handlers = createReviewWriteHandlers({ resolveSession: async () => resolved, reviews });
  const app = createApp({ onError: async (error, event) => void (await apiErrorHandler(error, event)) });
  const router = createRouter();
  router.get("/api/v1/me/reviews/:perfumeId", handlers.state);
  router.post("/api/v1/me/reviews/:perfumeId", handlers.submit);
  app.use(router);
  const web = toWebHandler(app);
  const post = (body: unknown, id = P) =>
    web(new Request(`http://x/api/v1/me/reviews/${id}`, { method: "POST", headers: { "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) }));
  return { reviews, post, get: (id = P) => web(new Request(`http://x/api/v1/me/reviews/${id}`)) };
}

describe("review write endpoints", () => {
  it("answer a guest with 401 and touch no data", async () => {
    const { reviews, post, get } = setup(null);
    expect((await get()).status).toBe(401);
    expect((await post({ ranking: 4, body: "ok" })).status).toBe(401);
    expect(reviews.state).not.toHaveBeenCalled();
    expect(reviews.submit).not.toHaveBeenCalled();
  });

  it("returns the viewer's state, never cacheable", async () => {
    const { reviews, get } = setup();
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(await res.json()).toEqual({ status: "none" });
    expect(reviews.state).toHaveBeenCalledWith(U, P);
  });

  it("stores a valid submission for the signed-in user with 201", async () => {
    const { reviews, post } = setup();
    const res = await post({ ranking: 4, body: "  Lovely.  " });
    expect(res.status).toBe(201);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(reviews.submit).toHaveBeenCalledWith(U, P, { ranking: 4, body: "Lovely." });
  });

  it.each([
    ["no ranking", { body: "ok" }],
    ["ranking 0", { ranking: 0, body: "ok" }],
    ["ranking 6", { ranking: 6, body: "ok" }],
    ["a fractional ranking", { ranking: 3.5, body: "ok" }],
    ["a string ranking", { ranking: "4", body: "ok" }],
    ["no text", { ranking: 4 }],
    ["blank text", { ranking: 4, body: "   " }],
    ["text over 1,000", { ranking: 4, body: "x".repeat(1001) }],
    ["a malformed body", "{nope"],
  ])("rejects %s with 400 and stores nothing", async (_name, body) => {
    const { reviews, post } = setup();
    expect((await post(body)).status).toBe(400);
    expect(reviews.submit).not.toHaveBeenCalled();
  });

  it("rejects a malformed perfume id with 400", async () => {
    const { reviews, post, get } = setup();
    expect((await post({ ranking: 4, body: "ok" }, "nope")).status).toBe(400);
    expect((await get("nope")).status).toBe(400);
    expect(reviews.submit).not.toHaveBeenCalled();
  });

  it("accepts exactly 1,000 characters", () => {
    expect(submitReviewSchema.safeParse({ ranking: 5, body: "x".repeat(1000) }).success).toBe(true);
  });
});
