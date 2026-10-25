// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { getAdminReview, listAdminReviews } from "../../server/services/admin-reviews.service";
import { createReviewFactory } from "../fixtures/review-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// Real-PostgreSQL contract for the admin reviews read API (admin-reviews spec): tab orders and their
// tie-breaks, search, filter, pendingCount, the Buyer badge, perfume statuses and disabled authors.
const ZERO = "00000000-0000-4000-8000-000000000000";
const at = (day: number, minute = 0) => new Date(Date.UTC(2026, 0, day, 12, minute));

dbSuite("admin reviews list", () => {
  const fx = useCatalogFixtures();
  const factory = createReviewFactory((sql, params) => fx.q(sql, params));
  let brandId: string;
  let actorId: string;
  let sizeId: string;
  const list = (query: Partial<Parameters<typeof listAdminReviews>[2]> = {}, actor = actorId) =>
    listAdminReviews({ db: fx.db }, actor, { status: "pending", page: 1, ...query });
  const ids = async (query?: Parameters<typeof list>[0]) => (await list(query)).items.map((item) => item.id);

  beforeEach(async () => {
    // The factory builds its own users; the catalog fixtures clear them before each test.
    brandId = await fx.brand("House", "خانه");
    actorId = await fx.user();
    sizeId = await fx.size(10, true);
  });

  it("defaults to the pending tab and returns the item shape", async () => {
    const perfume = await fx.perfume({ brandId, nameEn: "Sultan Oud", nameFa: "عود سلطانی", status: "published" });
    const review = await factory.review({ perfumeId: perfume.id, status: "pending", ranking: 4, body: "Line one\nLine two", author: { givenName: "Sara", familyName: "Rad" }, createdAt: at(1) });
    const result = await listAdminReviews({ db: fx.db }, actorId, { page: 1, status: "pending" });
    expect(result).toMatchObject({ total: 1, page: 1, pageSize: 20, pendingCount: 1 });
    const [phone] = await fx.q("SELECT phone_e164 FROM users WHERE id = $1", [review.userId]);
    expect(result.items[0]).toEqual({
      id: review.id,
      status: "pending",
      ranking: 4,
      body: "Line one\nLine two",
      buyer: false,
      createdAt: at(1).toISOString(),
      verifiedAt: null,
      moderatedAt: null,
      moderationReason: null,
      perfume: { id: perfume.id, name: { fa: "عود سلطانی", en: "Sultan Oud" }, status: "published" },
      author: { id: review.userId, givenName: "Sara", familyName: "Rad", phoneE164: phone!.phone_e164, disabled: false },
      moderator: null,
      ownReview: false,
    });
  });

  describe("orders", () => {
    it("pending: created_at ascending, then id ascending", async () => {
      const p = await fx.perfume({ brandId });
      const late = await factory.review({ perfumeId: p.id, status: "pending", createdAt: at(3) });
      const early = await factory.review({ perfumeId: p.id, status: "pending", createdAt: at(1) });
      const tieA = await factory.review({ perfumeId: p.id, status: "pending", createdAt: at(2) });
      const tieB = await factory.review({ perfumeId: p.id, status: "pending", createdAt: at(2) });
      const tied = [tieA.id, tieB.id].sort();
      expect(await ids()).toEqual([early.id, ...tied, late.id]);
    });

    it("verified: verified_at descending, then id descending", async () => {
      const p = await fx.perfume({ brandId });
      const old = await factory.review({ perfumeId: p.id, verifiedAt: at(1) });
      const fresh = await factory.review({ perfumeId: p.id, verifiedAt: at(5) });
      const tieA = await factory.review({ perfumeId: p.id, verifiedAt: at(3) });
      const tieB = await factory.review({ perfumeId: p.id, verifiedAt: at(3) });
      const tied = [tieA.id, tieB.id].sort().reverse();
      expect(await ids({ status: "verified" })).toEqual([fresh.id, ...tied, old.id]);
    });

    for (const status of ["rejected", "hidden"] as const) {
      it(`${status}: moderated_at descending, then id descending, and only that status`, async () => {
        const p = await fx.perfume({ brandId });
        const old = await factory.review({ perfumeId: p.id, status, moderatedAt: at(1), createdAt: at(1) });
        const fresh = await factory.review({ perfumeId: p.id, status, moderatedAt: at(9), createdAt: at(1) });
        const tieA = await factory.review({ perfumeId: p.id, status, moderatedAt: at(4), createdAt: at(1) });
        const tieB = await factory.review({ perfumeId: p.id, status, moderatedAt: at(4), createdAt: at(1) });
        await factory.review({ perfumeId: p.id, status: status === "hidden" ? "rejected" : "hidden", moderatedAt: at(20) });
        const tied = [tieA.id, tieB.id].sort().reverse();
        expect(await ids({ status })).toEqual([fresh.id, ...tied, old.id]);
      });
    }
  });

  describe("paging", () => {
    it("pages by 20 and answers an empty page past the end with the real total", async () => {
      const p = await fx.perfume({ brandId });
      for (let i = 0; i < 25; i += 1) await factory.review({ perfumeId: p.id, status: "pending", createdAt: at(1, i) });
      const first = await list({ page: 1 });
      const second = await list({ page: 2 });
      expect([first.items.length, second.items.length, first.total]).toEqual([20, 5, 25]);
      expect(new Set([...first.items, ...second.items].map((item) => item.id)).size).toBe(25);
      expect(await list({ page: 9 })).toMatchObject({ items: [], total: 25, page: 9, pageSize: 20, pendingCount: 25 });
    });
  });

  describe("pendingCount", () => {
    it("counts every pending review whatever the tab, search or filter", async () => {
      const a = await fx.perfume({ brandId, nameEn: "Alpha" });
      const b = await fx.perfume({ brandId, nameEn: "Beta" });
      await factory.review({ perfumeId: a.id, status: "pending", ranking: 1 });
      await factory.review({ perfumeId: b.id, status: "pending", ranking: 5 });
      await factory.review({ perfumeId: a.id, status: "verified" });
      await factory.review({ perfumeId: a.id, status: "rejected" });
      await factory.review({ perfumeId: a.id, status: "hidden" });
      expect((await list()).pendingCount).toBe(2);
      expect(await list({ status: "verified" })).toMatchObject({ total: 1, pendingCount: 2 });
      expect(await list({ ranking: 5 })).toMatchObject({ total: 1, pendingCount: 2 });
      expect(await list({ q: "nothing-matches" })).toMatchObject({ total: 0, pendingCount: 2 });
    });
  });

  describe("search and filter", () => {
    it("treats a phone-shaped query as an exact author-phone match, in any digit script", async () => {
      const p = await fx.perfume({ brandId, nameEn: "Phone Shaped" });
      const mine = await factory.review({ perfumeId: p.id, status: "pending" });
      const other = await factory.review({ perfumeId: p.id, status: "pending" });
      const [{ phone_e164: phone }] = (await fx.q("SELECT phone_e164 FROM users WHERE id = $1", [mine.userId])) as { phone_e164: string }[];
      const local = `0${phone.slice(3)}`;
      expect(await ids({ q: phone })).toEqual([mine.id]);
      expect(await ids({ q: local })).toEqual([mine.id]);
      // Persian digits: «۰۹۱۴...».
      expect(await ids({ q: local.replace(/\d/g, (d) => String.fromCharCode(0x06f0 + Number(d))) })).toEqual([mine.id]);
      expect(other.id).not.toBe(mine.id);
      // A different well-formed mobile matches nobody; it is not a contains-match.
      expect(await ids({ q: "09129999999" })).toEqual([]);
      // A partial number is not an exact match.
      expect(await ids({ q: local.slice(0, 8) })).toEqual([]);
    });

    it("matches the perfume's search text, normalized, with Yeh and Kaf variants", async () => {
      const kimia = await fx.perfume({ brandId, nameEn: "Kimia", nameFa: "کیمیا" });
      const sultan = await fx.perfume({ brandId, nameEn: "Sultan Oud", nameFa: "عود سلطانی" });
      const a = await factory.review({ perfumeId: kimia.id, status: "pending", createdAt: at(1) });
      const b = await factory.review({ perfumeId: sultan.id, status: "pending", createdAt: at(2) });
      expect(await ids({ q: "sultan" })).toEqual([b.id]);
      expect(await ids({ q: "SULTAN OUD" })).toEqual([b.id]);
      expect(await ids({ q: "عود" })).toEqual([b.id]);
      expect(await ids({ q: "كيميا" })).toEqual([a.id]); // Arabic Kaf and Yeh
      expect(await ids({ q: "nothing" })).toEqual([]);
    });

    it("treats % and _ literally", async () => {
      const p = await fx.perfume({ brandId, nameEn: "100% Pure" });
      const q = await fx.perfume({ brandId, nameEn: "Plain" });
      const a = await factory.review({ perfumeId: p.id, status: "pending" });
      await factory.review({ perfumeId: q.id, status: "pending" });
      expect(await ids({ q: "%" })).toEqual([a.id]);
      expect(await ids({ q: "_" })).toEqual([]);
    });

    it("does not search author names", async () => {
      const p = await fx.perfume({ brandId });
      await factory.review({ perfumeId: p.id, status: "pending", author: { givenName: "Zeynab", familyName: "Karimi" } });
      expect(await ids({ q: "Zeynab" })).toEqual([]);
    });

    it("filters by ranking and combines with search and tab", async () => {
      const p = await fx.perfume({ brandId, nameEn: "Combo" });
      const q = await fx.perfume({ brandId, nameEn: "Other" });
      const three = await factory.review({ perfumeId: p.id, status: "pending", ranking: 3 });
      await factory.review({ perfumeId: p.id, status: "pending", ranking: 5 });
      await factory.review({ perfumeId: q.id, status: "pending", ranking: 3 });
      await factory.review({ perfumeId: p.id, status: "verified", ranking: 3 });
      expect((await list({ ranking: 3 })).total).toBe(2);
      expect(await ids({ ranking: 3, q: "combo" })).toEqual([three.id]);
      expect((await list({ ranking: 3, status: "verified" })).total).toBe(1);
    });
  });

  describe("Buyer badge", () => {
    it("is true only for a paid order, neither cancelled nor refunded, containing that perfume by that author", async () => {
      const p = await fx.perfume({ brandId, nameEn: "Badge" });
      const other = await fx.perfume({ brandId, nameEn: "Elsewhere" });
      const paid = await factory.review({ perfumeId: p.id, status: "pending", createdAt: at(1) });
      const unpaid = await factory.review({ perfumeId: p.id, status: "pending", createdAt: at(2) });
      const refunded = await factory.review({ perfumeId: p.id, status: "pending", createdAt: at(3) });
      const otherPerfume = await factory.review({ perfumeId: p.id, status: "pending", createdAt: at(4) });
      const cancelled = await factory.review({ perfumeId: p.id, status: "pending", createdAt: at(5) });
      await factory.order({ userId: cancelled.userId, perfumeId: p.id, bottleSizeId: sizeId, state: "cancelled", paidAt: new Date() });
      await factory.order({ userId: paid.userId, perfumeId: p.id, bottleSizeId: sizeId });
      await factory.order({ userId: unpaid.userId, perfumeId: p.id, bottleSizeId: sizeId, state: "pending_payment", paidAt: null });
      await factory.order({ userId: refunded.userId, perfumeId: p.id, bottleSizeId: sizeId, state: "refunded" });
      await factory.order({ userId: otherPerfume.userId, perfumeId: other.id, bottleSizeId: sizeId });
      const buyers = Object.fromEntries((await list()).items.map((item) => [item.id, item.buyer]));
      expect(buyers).toEqual({ [paid.id]: true, [unpaid.id]: false, [refunded.id]: false, [otherPerfume.id]: false, [cancelled.id]: false });
    });
  });

  describe("perfume status, disabled authors, moderators", () => {
    it("lists reviews of draft and archived perfumes with their status", async () => {
      const draft = await fx.perfume({ brandId, status: "draft", nameEn: "Draft" });
      const archived = await fx.perfume({ brandId, status: "archived", nameEn: "Archived" });
      await factory.review({ perfumeId: draft.id, status: "pending", createdAt: at(1) });
      await factory.review({ perfumeId: archived.id, status: "pending", createdAt: at(2) });
      expect((await list()).items.map((item) => item.perfume.status)).toEqual(["draft", "archived"]);
    });

    it("shows the identity of a disabled author with the flag, and does not hide the review", async () => {
      const p = await fx.perfume({ brandId });
      const review = await factory.review({ perfumeId: p.id, status: "pending", author: { givenName: "Off", familyName: "Line" } });
      await fx.q("UPDATE users SET status = 'disabled' WHERE id = $1", [review.userId]);
      const [item] = (await list()).items;
      expect(item).toMatchObject({ id: review.id, author: { id: review.userId, givenName: "Off", familyName: "Line", disabled: true } });
    });

    it("names the moderator on moderated reviews, and null on pending ones", async () => {
      const p = await fx.perfume({ brandId });
      const moderatorId = await factory.user({ givenName: "Mina", familyName: "Admin" });
      const nameless = await factory.user();
      const pending = await factory.review({ perfumeId: p.id, status: "pending" });
      const verified = await factory.review({ perfumeId: p.id, status: "verified", moderatedBy: moderatorId, moderatedAt: at(2), verifiedAt: at(2) });
      const hidden = await factory.review({ perfumeId: p.id, status: "hidden", moderatedBy: nameless, moderatedAt: at(3) });
      expect((await list()).items.find((item) => item.id === pending.id)!.moderator).toBeNull();
      const [v] = (await list({ status: "verified" })).items;
      expect(v).toMatchObject({ id: verified.id, moderator: { id: moderatorId, name: "Mina Admin" }, moderatedAt: at(2).toISOString(), verifiedAt: at(2).toISOString() });
      const [h] = (await list({ status: "hidden" })).items;
      expect(h).toMatchObject({ id: hidden.id, moderator: { id: nameless, name: null }, moderationReason: "test reason" });
    });

    it("marks the actor's own reviews", async () => {
      const p = await fx.perfume({ brandId });
      const mine = await factory.review({ perfumeId: p.id, status: "pending", userId: actorId, createdAt: at(1) });
      const theirs = await factory.review({ perfumeId: p.id, status: "pending", createdAt: at(2) });
      const flags = Object.fromEntries((await list()).items.map((item) => [item.id, item.ownReview]));
      expect(flags).toEqual({ [mine.id]: true, [theirs.id]: false });
    });
  });

  describe("one review", () => {
    it("returns the item whatever its status, with ownReview for the actor", async () => {
      const p = await fx.perfume({ brandId });
      const hidden = await factory.review({ perfumeId: p.id, status: "hidden", userId: actorId });
      const item = await getAdminReview({ db: fx.db }, actorId, hidden.id);
      expect(item).toMatchObject({ id: hidden.id, status: "hidden", ownReview: true, perfume: { id: p.id } });
      expect((await getAdminReview({ db: fx.db }, ZERO, hidden.id)).ownReview).toBe(false);
    });

    it("answers 404 not_found for an unknown id", async () => {
      await expect(getAdminReview({ db: fx.db }, actorId, ZERO)).rejects.toMatchObject({ statusCode: 404, data: { code: "not_found" } });
    });
  });
});
