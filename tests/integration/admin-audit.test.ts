// @vitest-environment node
import { expect, it } from "vitest";
import { brands } from "../../server/database/schema";
import { auditedTransaction } from "../../server/services/admin-audit.service";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

dbSuite("audited admin writes", () => {
  const fx = useCatalogFixtures();
  const brandCount = async () => Number((await fx.q("SELECT count(*)::int AS n FROM brands"))[0]!.n);
  const events = async (entityId: string) => await fx.q("SELECT * FROM admin_audit_events WHERE entity_id = $1", [entityId]);

  it("commits the write and its audit event together", async () => {
    const actorUserId = await fx.user();
    const id = await auditedTransaction(fx.db, { actorUserId, correlationId: "req-1" }, async (tx) => {
      const [row] = await tx.insert(brands).values({ nameEn: "Dior" }).returning({ id: brands.id });
      return {
        result: row!.id,
        audit: { action: "brand.create", entityType: "brand", entityId: row!.id, changeSummary: { fields: ["nameEn"] } },
      };
    });

    expect(await brandCount()).toBe(1);
    const [event] = await events(id);
    expect(event).toMatchObject({
      actor_user_id: actorUserId,
      action: "brand.create",
      entity_type: "brand",
      outcome: "success",
      correlation_id: "req-1",
      change_summary: { fields: ["nameEn"] },
    });
  });

  it("rolls the write back when the audit event cannot be written", async () => {
    const actorUserId = await fx.user();
    await expect(
      auditedTransaction(fx.db, { actorUserId }, async (tx) => {
        await tx.insert(brands).values({ nameEn: "Chanel" });
        return { result: null, audit: { action: "  ", entityType: "brand" } };
      }),
    ).rejects.toThrow();
    expect(await brandCount()).toBe(0);
  });

  it("writes no audit event when the mutation itself fails", async () => {
    const actorUserId = await fx.user();
    await expect(
      auditedTransaction(fx.db, { actorUserId }, async (tx) => {
        await tx.insert(brands).values({ nameEn: "   " }); // violates brands_name_en_not_blank
        return { result: null, audit: { action: "brand.create", entityType: "brand", entityId: "x" } };
      }),
    ).rejects.toThrow();
    expect(await events("x")).toHaveLength(0);
    expect(await brandCount()).toBe(0);
  });
});
