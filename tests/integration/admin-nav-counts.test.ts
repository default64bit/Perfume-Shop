// @vitest-environment node
import { beforeEach, expect, it } from "vitest";
import { getNavCounts } from "../../server/services/admin-nav-counts.service";
import type { AdminActor } from "../../server/services/authorization";
import { createReviewFactory } from "../fixtures/review-factory";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

dbSuite("admin nav counts", () => {
  const fx = useCatalogFixtures();
  const factory = createReviewFactory((sql, params) => fx.q(sql, params));
  const actor = (...permissions: string[]): AdminActor => ({ userId: crypto.randomUUID(), permissions, isSuper: false, has: (key) => permissions.includes(key) });
  let perfumeId: string;

  beforeEach(async () => {
    perfumeId = (await fx.perfume({ brandId: await fx.brand("House") })).id;
  });

  it("counts only pending reviews, whatever the perfume status or author state", async () => {
    const draft = await fx.perfume({ brandId: await fx.brand("Other"), status: "draft" });
    const disabled = await factory.review({ perfumeId, status: "pending" });
    await fx.q("UPDATE users SET status = 'disabled' WHERE id = $1", [disabled.userId]);
    await factory.review({ perfumeId: draft.id, status: "pending" });
    for (const status of ["verified", "rejected", "hidden"] as const) await factory.review({ perfumeId, status });
    expect(await getNavCounts({ db: fx.db }, actor("moderate-reviews"))).toEqual({ newest: null, inboxUnread: 0, pendingReviews: 2 });
  });

  it("is zero, present, when nothing is waiting", async () => {
    expect(await getNavCounts({ db: fx.db }, actor("moderate-reviews"))).toEqual({ newest: null, inboxUnread: 0, pendingReviews: 0 });
  });

  it("omits a count the actor does not own the permission for", async () => {
    await factory.review({ perfumeId, status: "pending" });
    expect(await getNavCounts({ db: fx.db }, actor("view-users"))).toEqual({ newest: null, inboxUnread: 0 });
  });
});
