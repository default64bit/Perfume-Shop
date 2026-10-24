// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { submitReviewSchema } from "../../shared/schemas/review-write";
import { moderateReview, type ReviewAction } from "../../server/services/admin-reviews.service";
import { submitReview } from "../../server/services/reviews-write.service";
import type { AdminActor } from "../../server/services/authorization";
import { createReviewFactory, type ReviewStatus } from "../fixtures/review-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// Real-PostgreSQL contract for review moderation (admin-reviews spec): the three transitions, final
// states, self-moderation, the row lock, the audit event and its rollback.
const NOBODY = "00000000-0000-4000-8000-000000000000";
const REASON = "Contains a phone number";

dbSuite("admin review moderation", () => {
  const fx = useCatalogFixtures();
  const factory = createReviewFactory((sql, params) => fx.q(sql, params));
  let brandId: string;
  let perfumeId: string;
  let moderatorId: string;
  const actorOf = (userId: string): AdminActor => ({ userId, permissions: ["moderate-reviews"], isSuper: false, has: () => true });
  const run = (id: string, action: ReviewAction, reason?: string, actorId = moderatorId, context = { actorUserId: actorId }) =>
    moderateReview({ db: fx.db }, actorOf(actorId), context, id, action, reason);
  const row = async (id: string) => (await fx.q("SELECT * FROM reviews WHERE id = $1", [id]))[0]!;
  const audit = async () => await fx.q("SELECT * FROM admin_audit_events WHERE entity_type = 'review' ORDER BY created_at");
  const rejection = async (promise: Promise<unknown>) => (await promise.then(() => null, (error: unknown) => error)) as { statusCode: number; data: { code: string } };
  const seed = async (status: ReviewStatus = "pending", extra: Partial<Parameters<typeof factory.review>[0]> = {}) => factory.review({ perfumeId, status, ...extra });

  beforeEach(async () => {
    brandId = await fx.brand("House");
    perfumeId = (await fx.perfume({ brandId })).id;
    moderatorId = await fx.user();
  });

  it("verify: pending to verified, sets verified_at, moderated_at and moderated_by, audits without a reason", async () => {
    const review = await seed("pending", { createdAt: new Date("2026-01-01T00:00:00Z"), ranking: 4, body: "Secret review text" });
    const item = await run(review.id, "verify");
    expect(item).toMatchObject({ id: review.id, status: "verified", moderationReason: null, moderator: { id: moderatorId } });
    expect(item.verifiedAt).toBe(item.moderatedAt);
    const stored = await row(review.id);
    expect(stored).toMatchObject({ status: "verified", moderated_by: moderatorId, moderation_reason: null });
    expect(stored.verified_at).toEqual(stored.moderated_at);
    expect(stored.verified_at.getTime()).toBeGreaterThan(Date.now() - 60_000);
    const [event, ...rest] = await audit();
    expect(rest).toEqual([]);
    expect(event).toMatchObject({ action: "review.verify", entity_type: "review", entity_id: review.id, actor_user_id: moderatorId, outcome: "success", reason: null });
    expect(event!.change_summary).toEqual({ perfumeId, authorId: review.userId, ranking: 4, from: "pending", to: "verified" });
    expect(JSON.stringify(event)).not.toContain("Secret review text");
  });

  it("reject: pending to rejected with the reason, and the author may submit a new review", async () => {
    const review = await seed("pending");
    const item = await run(review.id, "reject", REASON);
    expect(item).toMatchObject({ status: "rejected", moderationReason: REASON, verifiedAt: null });
    expect(await row(review.id)).toMatchObject({ status: "rejected", moderation_reason: REASON, moderated_by: moderatorId, verified_at: null });
    const [event] = await audit();
    expect(event).toMatchObject({ action: "review.reject", reason: REASON });
    expect(event!.change_summary).toMatchObject({ from: "pending", to: "rejected" });
    expect(await submitReview({ db: fx.db, userId: review.userId, perfumeId, input: submitReviewSchema.parse({ ranking: 5, body: "Again" }) })).toEqual({ status: "pending" });
  });

  it("hide: verified to hidden with the reason, keeps verified_at, and the author may submit a new review", async () => {
    const verifiedAt = new Date("2026-01-02T00:00:00Z");
    const review = await seed("verified", { verifiedAt, createdAt: verifiedAt });
    const item = await run(review.id, "hide", REASON);
    expect(item).toMatchObject({ status: "hidden", moderationReason: REASON, verifiedAt: verifiedAt.toISOString(), moderator: { id: moderatorId } });
    const stored = await row(review.id);
    expect(stored).toMatchObject({ status: "hidden", moderation_reason: REASON, moderated_by: moderatorId });
    expect(stored.verified_at).toEqual(verifiedAt);
    expect(stored.moderated_at.getTime()).toBeGreaterThan(verifiedAt.getTime());
    expect((await audit())[0]).toMatchObject({ action: "review.hide", reason: REASON });
    expect(await submitReview({ db: fx.db, userId: review.userId, perfumeId, input: submitReviewSchema.parse({ ranking: 3, body: "Back" }) })).toEqual({ status: "pending" });
  });

  describe("disallowed transitions answer 409 invalid_transition and change nothing", () => {
    const cases: Array<[ReviewStatus, ReviewAction]> = [
      ["pending", "hide"],
      ["verified", "verify"],
      ["verified", "reject"],
      ["rejected", "verify"],
      ["rejected", "reject"],
      ["rejected", "hide"],
      ["hidden", "verify"],
      ["hidden", "reject"],
      ["hidden", "hide"],
    ];
    for (const [status, action] of cases) {
      it(`${action} on ${status}`, async () => {
        const review = await seed(status);
        const before = await row(review.id);
        const error = await rejection(run(review.id, action, REASON));
        expect([error.statusCode, error.data.code]).toEqual([409, "invalid_transition"]);
        expect(await row(review.id)).toEqual(before);
        expect(await audit()).toEqual([]);
      });
    }

    it("repeating an action", async () => {
      const review = await seed("pending");
      await run(review.id, "verify");
      expect((await rejection(run(review.id, "verify"))).data.code).toBe("invalid_transition");
      expect(await audit()).toHaveLength(1);
    });
  });

  it("answers 404 not_found for an unknown review", async () => {
    expect(await rejection(run(NOBODY, "verify"))).toMatchObject({ statusCode: 404, data: { code: "not_found" } });
  });

  it("refuses an admin their own review with 403 own_review, whatever the action, and changes nothing", async () => {
    const pending = await seed("pending", { userId: moderatorId });
    for (const action of ["verify", "reject"] as const) {
      expect(await rejection(run(pending.id, action, REASON))).toMatchObject({ statusCode: 403, data: { code: "own_review" } });
    }
    const verified = await factory.review({ perfumeId: (await fx.perfume({ brandId })).id, status: "verified", userId: moderatorId });
    expect(await rejection(run(verified.id, "hide", REASON))).toMatchObject({ statusCode: 403, data: { code: "own_review" } });
    expect(await row(pending.id)).toMatchObject({ status: "pending", moderated_by: null });
    expect(await row(verified.id)).toMatchObject({ status: "verified" });
    expect(await audit()).toEqual([]);
  });

  it("works on draft and archived perfumes and on disabled authors", async () => {
    const draft = await fx.perfume({ brandId, status: "draft" });
    const archived = await fx.perfume({ brandId, status: "archived" });
    const a = await factory.review({ perfumeId: draft.id, status: "pending" });
    const b = await factory.review({ perfumeId: archived.id, status: "pending" });
    const c = await seed("pending");
    await fx.q("UPDATE users SET status = 'disabled' WHERE id = $1", [c.userId]);
    expect((await run(a.id, "verify")).status).toBe("verified");
    expect((await run(b.id, "reject", REASON)).status).toBe("rejected");
    expect((await run(c.id, "verify")).status).toBe("verified");
    expect((await run(c.id, "hide", REASON)).status).toBe("hidden");
    expect(await audit()).toHaveLength(4);
  });

  it("lets exactly one of two concurrent moderators win; the other gets 409 invalid_transition", async () => {
    for (let round = 0; round < 5; round += 1) {
      const review = await seed("pending");
      const other = await fx.user();
      const results = await Promise.allSettled([run(review.id, "verify"), run(review.id, "reject", REASON, other)]);
      const won = results.filter((result) => result.status === "fulfilled");
      const lost = results.filter((result): result is PromiseRejectedResult => result.status === "rejected");
      expect([won.length, lost.length]).toEqual([1, 1]);
      expect(lost[0]!.reason).toMatchObject({ statusCode: 409, data: { code: "invalid_transition" } });
      const stored = await row(review.id);
      expect(["verified", "rejected"]).toContain(stored.status);
      expect((await fx.q("SELECT 1 FROM admin_audit_events WHERE entity_id = $1", [review.id])).length).toBe(1);
    }
  });

  it("rolls the change back when the audit event cannot be written", async () => {
    const review = await seed("verified");
    // An actor with no user row makes the audit insert fail its foreign key.
    await expect(run(review.id, "hide", REASON, moderatorId, { actorUserId: NOBODY })).rejects.toThrow();
    expect(await row(review.id)).toMatchObject({ status: "verified", moderation_reason: null });
    expect(await audit()).toEqual([]);
  });
});
