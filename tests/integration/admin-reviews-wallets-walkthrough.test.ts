// @vitest-environment node
import { expect, it } from "vitest";
import { getNavCounts } from "../../server/services/admin-nav-counts.service";
import { getAdminReview, listAdminReviews, moderateReview } from "../../server/services/admin-reviews.service";
import { adjustWallet, getAdminWallet, listAdminWalletTransactions, listAdminWallets } from "../../server/services/admin-wallets.service";
import type { AdminActor } from "../../server/services/authorization";
import { getPerfumeReviews } from "../../server/services/catalog-reviews.service";
import { myReviewState, submitReview } from "../../server/services/reviews-write.service";
import { getWallet, listWalletTransactions } from "../../server/services/wallet.service";
import { submitReviewSchema } from "../../shared/schemas/review-write";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// The acceptance walkthrough of the admin Reviews and Wallets effort (plan, "Acceptance walkthrough"),
// from an empty database through the real services and PostgreSQL: a shopper submits two reviews; the
// moderator sees the Pending count and the nav count, verifies one (public once the cache is bypassed)
// and rejects the other with a reason (the shopper may write a new one and is told nothing); an admin
// finds the shopper's wallet by phone, credits 50,000 Toman, sees the history row with their name,
// deducts 20,000, is refused a deduction beyond Spendable, and the shopper's own wallet shows both
// "Shop adjustment" rows with the reasons and without the admin's name.
dbSuite("fresh-database walkthrough (admin reviews and wallets)", () => {
  const fx = useCatalogFixtures();

  it("takes two reviews and an empty wallet through moderation and two adjustments", async () => {
    const brandId = await fx.brand("Walkthrough House");
    const oud = await fx.perfume({ brandId, nameEn: "Walkthrough Oud", nameFa: "عود آزمون" });
    const musk = await fx.perfume({ brandId, nameEn: "Walkthrough Musk", nameFa: "مشک آزمون" });
    const shopperId = await fx.user();
    await fx.q("UPDATE users SET given_name = 'Nia', family_name = 'Shopper' WHERE id = $1", [shopperId]);
    const moderatorId = await fx.user();
    const walletAdminId = await fx.user(); // the default admin
    await fx.q("UPDATE users SET given_name = 'Mina', family_name = 'Moderator' WHERE id = $1", [moderatorId]);
    await fx.q("UPDATE users SET given_name = 'Dara', family_name = 'Admin' WHERE id = $1", [walletAdminId]);
    const actor = (userId: string, permissions: string[]): AdminActor => ({ userId, permissions, isSuper: false, has: (key) => permissions.includes(key) });
    const moderator = actor(moderatorId, ["moderate-reviews"]);
    const walletAdmin = actor(walletAdminId, ["view-wallets", "view-wallet-transactions", "adjust-wallets"]);
    const deps = { db: fx.db };
    const failure = (promise: Promise<unknown>) => promise.then(() => null, (error: { statusCode: number; data: { code: string; availableToman?: number } }) => error);
    const [{ phone_e164: phone }] = (await fx.q("SELECT phone_e164 FROM users WHERE id = $1", [shopperId])) as { phone_e164: string }[];

    // --- Reviews ------------------------------------------------------------------------------
    // 1. The shopper submits two reviews, one per perfume. Both wait for verification.
    for (const [perfumeId, body] of [[oud.id, "A deep, smoky oud."], [musk.id, "Soft musk, call me on 09120000000."]] as const) {
      await submitReview({ db: fx.db, userId: shopperId, perfumeId, input: submitReviewSchema.parse({ ranking: 5, body }) });
    }
    expect(await myReviewState({ db: fx.db, userId: shopperId, perfumeId: oud.id })).toEqual({ status: "pending" });
    expect((await getPerfumeReviews({ db: fx.db, slug: oud.slug })).items).toEqual([]);

    // 2. The moderator sees the badge count and "Pending (2)", oldest first, with the author's identity.
    expect(await getNavCounts(deps, moderator)).toEqual({ newest: null, inboxUnread: expect.any(Number), pendingReviews: 2 });
    expect(await getNavCounts(deps, walletAdmin)).toEqual({ newest: null, inboxUnread: expect.any(Number) }); // no queue count is theirs to see
    const queue = await listAdminReviews(deps, moderatorId, { status: "pending", page: 1 });
    expect(queue).toMatchObject({ total: 2, pendingCount: 2 });
    expect(queue.items.map((item) => item.perfume.name.en)).toEqual(["Walkthrough Oud", "Walkthrough Musk"]);
    expect(queue.items[0]!.author).toMatchObject({ id: shopperId, givenName: "Nia", phoneE164: phone, disabled: false });
    const [oudReview, muskReview] = queue.items;

    // 3. The moderator verifies the first. It leaves the queue, the counts drop, and it is public.
    const verified = await moderateReview(deps, moderator, { actorUserId: moderatorId }, oudReview!.id, "verify");
    expect(verified).toMatchObject({ status: "verified", moderator: { id: moderatorId, name: "Mina Moderator" } });
    expect(await getNavCounts(deps, moderator)).toEqual({ newest: null, inboxUnread: expect.any(Number), pendingReviews: 1 });
    // The list reads the database directly here, so the public cache window is bypassed.
    const publicList = await getPerfumeReviews({ db: fx.db, slug: oud.slug });
    expect(publicList.items.map((item) => item.body)).toEqual(["A deep, smoky oud."]);
    expect(publicList.items[0]).not.toHaveProperty("phone");

    // 4. The moderator rejects the second with a reason. It stays hidden and nothing tells the shopper.
    const rejected = await moderateReview(deps, moderator, { actorUserId: moderatorId }, muskReview!.id, "reject", "Contains a phone number");
    expect(rejected).toMatchObject({ status: "rejected", moderationReason: "Contains a phone number" });
    expect((await getPerfumeReviews({ db: fx.db, slug: musk.slug })).items).toEqual([]);
    expect(await myReviewState({ db: fx.db, userId: shopperId, perfumeId: musk.id })).toEqual({ status: "none" }); // no rejection notice, and free to write again
    expect((await fx.q("SELECT count(*)::int AS n FROM notifications"))[0]!.n).toBe(0);

    // 5. The shopper writes a new review for that perfume; it is pending, and the rejected one is final.
    await submitReview({ db: fx.db, userId: shopperId, perfumeId: musk.id, input: submitReviewSchema.parse({ ranking: 4, body: "Soft musk, no phone number this time." }) });
    expect(await getNavCounts(deps, moderator)).toEqual({ newest: null, inboxUnread: expect.any(Number), pendingReviews: 1 });
    expect((await failure(moderateReview(deps, moderator, { actorUserId: moderatorId }, muskReview!.id, "verify")))?.data.code).toBe("invalid_transition");
    expect((await getAdminReview(deps, moderatorId, muskReview!.id)).status).toBe("rejected");
    const audit = await fx.q("SELECT action, reason, change_summary FROM admin_audit_events WHERE entity_type = 'review' ORDER BY created_at");
    expect(audit.map((event) => event.action)).toEqual(["review.verify", "review.reject"]);
    expect(audit[1]!.reason).toBe("Contains a phone number");
    expect(JSON.stringify(audit)).not.toContain("call me");

    // --- Wallets ------------------------------------------------------------------------------
    // 6. The shopper has no wallet row. The admin finds them by phone, as zeros, and opens the detail.
    expect((await fx.q("SELECT count(*)::int AS n FROM wallet_accounts"))[0]!.n).toBe(0);
    const found = await listAdminWallets(deps, { page: 1, q: phone.replace("+98", "0") });
    expect(found.items).toHaveLength(1);
    expect(found.items[0]).toMatchObject({ userId: shopperId, givenName: "Nia", postedBalanceToman: 0, availableToman: 0, lastActivityAt: null });
    expect(await getAdminWallet(deps, walletAdminId, shopperId)).toMatchObject({ postedBalanceToman: 0, holds: [], ownWallet: false });
    expect(await listAdminWallets(deps, { page: 1 })).toMatchObject({ total: 0, totals: { postedToman: 0, heldToman: 0 } });

    // 7. The admin credits 50,000 Toman with a reason; the wallet row appears with exactly one entry.
    const credit = await adjustWallet(deps, walletAdmin, { actorUserId: walletAdminId }, shopperId, { direction: "credit", amountToman: 50_000, reason: "Welcome gift", requestId: crypto.randomUUID() });
    expect(credit.result.balances).toEqual({ postedBalanceToman: 50_000, heldToman: 0, availableToman: 50_000 });
    const history = await listAdminWalletTransactions(deps, shopperId, { page: 1 });
    expect(history.items).toHaveLength(1);
    expect(history.items[0]).toMatchObject({ type: "adjustment", amountToman: 50_000, balanceAfterToman: 50_000, reason: "Welcome gift", actor: { id: walletAdminId, name: "Dara Admin" } });

    // 8. The admin deducts 20,000, and is refused a deduction beyond Spendable (30,000 is left).
    const debit = await adjustWallet(deps, walletAdmin, { actorUserId: walletAdminId }, shopperId, { direction: "debit", amountToman: 20_000, reason: "Duplicate gift correction", requestId: crypto.randomUUID() });
    expect(debit.result.balances.postedBalanceToman).toBe(30_000);
    const refused = await failure(adjustWallet(deps, walletAdmin, { actorUserId: walletAdminId }, shopperId, { direction: "debit", amountToman: 30_001, reason: "Too much", requestId: crypto.randomUUID() }));
    expect([refused?.statusCode, refused?.data.code, refused?.data.availableToman]).toEqual([422, "insufficient_funds", 30_000]);
    expect((await listAdminWalletTransactions(deps, shopperId, { page: 1 })).items.map((item) => item.amountToman)).toEqual([-20_000, 50_000]);
    expect((await fx.q("SELECT action FROM admin_audit_events WHERE entity_type = 'wallet'")).map((event) => event.action)).toEqual(["wallet.adjust", "wallet.adjust"]);
    expect(await listAdminWallets(deps, { page: 1 })).toMatchObject({ total: 1, totals: { postedToman: 30_000, heldToman: 0 } });

    // 9. The shopper's own wallet shows both "Shop adjustment" rows with the reasons, and never the admin.
    const mine = await listWalletTransactions({ db: fx.db, userId: shopperId });
    expect(mine.items.map((item) => [item.type, item.amountToman, item.reason])).toEqual([
      ["adjustment", -20_000, "Duplicate gift correction"],
      ["adjustment", 50_000, "Welcome gift"],
    ]);
    expect(JSON.stringify(mine)).not.toMatch(/Dara|Admin|actor/);
    expect(JSON.stringify(mine)).not.toContain(walletAdminId);
    expect(await getWallet({ db: fx.db, userId: shopperId, now: () => new Date(), topupLimits: { minToman: 1_000, maxToman: 100_000_000 } })).toMatchObject({ postedBalanceToman: 30_000, heldToman: 0, availableToman: 30_000 });
  });
});
