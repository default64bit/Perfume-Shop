// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { REVIEW_SUBMISSIONS_PER_HOUR, submitReviewSchema } from "../../shared/schemas/review-write";
import { myReviewState, submitReview } from "../../server/services/reviews-write.service";
import { createReviewFactory } from "../fixtures/review-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

dbSuite("review submission", () => {
  // Registered before the fixtures' own cleanup: reviews reference users, which that cleanup deletes.
  let clear: () => Promise<unknown>;
  beforeEach(async () => {
    await clear();
  });
  const fx = useCatalogFixtures();
  clear = () => fx.q("DELETE FROM reviews");
  const factory = createReviewFactory((sql, params) => fx.q(sql, params));
  let brandId: string;
  const make = (extra: Partial<Parameters<typeof fx.perfume>[0]> = {}) => fx.perfume({ brandId, ...extra });
  const input = { ranking: 4, body: "Warm and long lasting." };
  const submit = (userId: string, perfumeId: string, extra: Partial<Parameters<typeof submitReview>[0]> = {}) =>
    submitReview({ db: fx.db, userId, perfumeId, input, ...extra });
  const rows = (userId: string) => fx.q("SELECT status, ranking, body FROM reviews WHERE user_id = $1 ORDER BY created_at", [userId]);

  beforeEach(async () => {
    brandId = await fx.brand("House");
  });

  it("stores a pending review with the ranking and the trimmed text", async () => {
    const userId = await fx.user();
    const p = await make();
    expect(await submitReview({ db: fx.db, userId, perfumeId: p.id, input: submitReviewSchema.parse({ ranking: 4, body: "  Warm.  " }) })).toEqual({ status: "pending" });
    expect(await rows(userId)).toEqual([{ status: "pending", ranking: 4, body: "Warm." }]);
  });

  it("refuses a second review while one is pending or verified (409) and stores nothing more", async () => {
    const userId = await fx.user();
    const p = await make();
    await submit(userId, p.id);
    await expect(submit(userId, p.id)).rejects.toMatchObject({ statusCode: 409, data: { code: "review_exists" } });
    await fx.q("UPDATE reviews SET status = 'verified', verified_at = now() WHERE user_id = $1", [userId]);
    await expect(submit(userId, p.id)).rejects.toMatchObject({ statusCode: 409 });
    expect(await rows(userId)).toHaveLength(1);
  });

  it.each(["rejected", "hidden"] as const)("accepts a new review after the earlier one was %s", async (status) => {
    const p = await make();
    const { userId } = await factory.review({ perfumeId: p.id, status });
    expect(await myReviewState({ db: fx.db, userId, perfumeId: p.id })).toEqual({ status: "none" });
    expect(await submit(userId, p.id)).toEqual({ status: "pending" });
    expect((await rows(userId)).map((r) => r.status)).toEqual([status, "pending"]);
  });

  it("allows the same user one review per perfume and different users on one perfume", async () => {
    const [a, b] = [await fx.user(), await fx.user()];
    const [p1, p2] = [await make(), await make()];
    await submit(a, p1.id);
    await submit(a, p2.id);
    await submit(b, p1.id);
    expect((await rows(a)).length + (await rows(b)).length).toBe(3);
  });

  it("reports none, pending and verified for the viewer only", async () => {
    const [a, b] = [await fx.user(), await fx.user()];
    const p = await make();
    expect(await myReviewState({ db: fx.db, userId: a, perfumeId: p.id })).toEqual({ status: "none" });
    await submit(a, p.id);
    expect(await myReviewState({ db: fx.db, userId: a, perfumeId: p.id })).toEqual({ status: "pending" });
    expect(await myReviewState({ db: fx.db, userId: b, perfumeId: p.id })).toEqual({ status: "none" });
    await fx.q("UPDATE reviews SET status = 'verified', verified_at = now() WHERE user_id = $1", [a]);
    expect(await myReviewState({ db: fx.db, userId: a, perfumeId: p.id })).toEqual({ status: "verified" });
  });

  it.each(["draft", "archived"] as const)("refuses a %s perfume like an unknown one (404) and stores nothing", async (status) => {
    const userId = await fx.user();
    const p = await make({ status });
    await expect(submit(userId, p.id)).rejects.toMatchObject({ statusCode: 404, data: { code: "perfume_not_found" } });
    await expect(submit(userId, "00000000-0000-7000-8000-000000000000")).rejects.toMatchObject({ statusCode: 404, data: { code: "perfume_not_found" } });
    expect(await rows(userId)).toEqual([]);
  });

  it("stops the sixth submission within an hour with 429 and a retry delay, then lifts as the oldest ages out", async () => {
    const userId = await fx.user();
    const now = new Date("2026-10-21T12:00:00Z");
    for (let i = 0; i < REVIEW_SUBMISSIONS_PER_HOUR; i += 1) {
      const p = await make();
      await fx.q(
        "INSERT INTO reviews (user_id, perfume_id, ranking, body, status, created_at) VALUES ($1,$2,5,'x','pending',$3)",
        [userId, p.id, new Date(now.getTime() - (50 - i * 10) * 60_000)],
      );
    }
    const sixth = await make();
    // The oldest counted submission is 50 minutes old: the limit lifts in 10 minutes.
    await expect(submit(userId, sixth.id, { now })).rejects.toMatchObject({ statusCode: 429, data: { code: "rate_limited", retryAfter: 600 } });
    expect(await rows(userId)).toHaveLength(REVIEW_SUBMISSIONS_PER_HOUR);
    await expect(submit(userId, sixth.id, { now: new Date(now.getTime() + 601_000) })).resolves.toEqual({ status: "pending" });
  });

  it("answers 409 before 429 for a perfume the user has already reviewed", async () => {
    const userId = await fx.user();
    const first = await make();
    await submit(userId, first.id);
    await expect(submit(userId, first.id)).rejects.toMatchObject({ statusCode: 409 });
  });

  it("lets concurrent submissions for one perfume store exactly one", async () => {
    const userId = await fx.user();
    const p = await make();
    const results = await Promise.allSettled([submit(userId, p.id), submit(userId, p.id), submit(userId, p.id)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await rows(userId)).toHaveLength(1);
  });
});
