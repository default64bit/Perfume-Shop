// @vitest-environment node
import { beforeEach, describe, expect, it } from "vitest";
import { faqCreateSchema, faqOrderSchema, faqUpdateSchema } from "../../shared/schemas/admin-shop-content";
import { createFaq, deleteFaq, listFaqs, reorderFaqs, updateFaq } from "../../server/services/admin-faqs.service";
import { buildFaqSection } from "../../server/services/landing-faq.service";
import { getSiteInfo } from "../../server/services/site-info.service";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// Real-PostgreSQL contract for the FAQ tab of the Shop content admin API (admin-shop-content spec "FAQ tab"; shop-content
// spec "FAQ entries and ordering"): append on create, the stale check on edit, the complete-order reorder and its stale
// answer, and audit summaries that never hold question or answer text.
dbSuite("admin shop content: FAQ", () => {
  const fx = useCatalogFixtures();
  const deps = () => ({ db: fx.db });
  let adminId: string;
  const context = () => ({ actorUserId: adminId, correlationId: "req-1" });
  const failure = (promise: Promise<unknown>) => promise.then(() => null, (error: { statusCode: number; data: { code: string; current?: Record<string, unknown> } }) => error);
  const audit = () => fx.q("SELECT action, entity_id, change_summary FROM admin_audit_events WHERE entity_type = 'faq' ORDER BY created_at, id");

  beforeEach(async () => {
    await fx.q("DELETE FROM admin_audit_events WHERE entity_type = 'faq'");
    adminId = (await fx.q("INSERT INTO users (phone_e164, phone_verified_at, given_name, family_name) VALUES ('+989129990012', now(), 'Mina', 'Rad') RETURNING id"))[0]!.id as string;
  });

  const texts = (label: string) => ({ questionFa: `پرسش ${label}`, questionEn: `Question ${label}`, answerFa: `پاسخ ${label}`, answerEn: `Answer ${label}` });
  const create = (label: string) => createFaq(deps(), context(), faqCreateSchema.parse(texts(label)));
  const order = async () => (await listFaqs(deps())).items.map((faq) => faq.questionEn);
  const reorder = (ids: string[]) => reorderFaqs(deps(), context(), faqOrderSchema.parse({ ids }));

  describe("creating", () => {
    it("appends each new entry at the end and makes it public at once", async () => {
      await create("A");
      await create("B");
      const third = await create("C");
      expect(third).toMatchObject({ position: 3, questionEn: "Question C", answerFa: "پاسخ C" });
      expect(await order()).toEqual(["Question A", "Question B", "Question C"]);
      expect((await buildFaqSection(deps())).entries.map((entry) => entry.question.en)).toEqual(["Question A", "Question B", "Question C"]);
      expect((await getSiteInfo(deps())).hasFaqs).toBe(true);
    });

    it("gives concurrent creates their own last places", async () => {
      await Promise.all(["A", "B", "C", "D"].map(create));
      const positions = await fx.q("SELECT position FROM faqs ORDER BY position");
      expect(positions.map((row) => row.position)).toEqual([1, 2, 3, 4]);
    });

    it("writes one faq.create event with the position and total, never the text", async () => {
      await create("A");
      const created = await create("B");
      const events = await audit();
      expect(events.at(-1)).toMatchObject({ action: "faq.create", entity_id: created.id, change_summary: { position: 2, total: 2 } });
      expect(JSON.stringify(events)).not.toMatch(/Question|Answer|پرسش|پاسخ/);
    });
  });

  describe("validation (the shared schema)", () => {
    it("requires all four texts and keeps the answer's line breaks", () => {
      const result = faqCreateSchema.safeParse({ ...texts("A"), answerEn: "  " });
      expect(result.success).toBe(false);
      expect(result.error?.issues.map((issue) => [issue.path.join("."), issue.message])).toEqual([["answerEn", "required"]]);
      expect(faqCreateSchema.parse({ ...texts("A"), answerFa: "خط یک\r\nخط دو" }).answerFa).toBe("خط یک\nخط دو");
    });

    it("limits a question to one line of 200 and an answer to 2,000 characters", () => {
      const issue = (patch: Record<string, string>) => faqCreateSchema.safeParse({ ...texts("A"), ...patch }).error?.issues[0]?.message;
      expect(faqCreateSchema.safeParse({ ...texts("A"), questionEn: "q".repeat(200), answerEn: "a".repeat(2000) }).success).toBe(true);
      expect(issue({ questionEn: "q".repeat(201) })).toBe("too_long");
      expect(issue({ answerEn: "a".repeat(2001) })).toBe("too_long");
      expect(issue({ questionFa: "یک\nدو" })).toBe("invalid");
      expect(issue({ answerFa: "bad\u0007" })).toBe("invalid");
    });

    it("rejects a reorder that names an entry twice or is not a list of ids", () => {
      expect(faqOrderSchema.safeParse({ ids: ["0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b", "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b"] }).success).toBe(false);
      expect(faqOrderSchema.safeParse({ ids: ["x"] }).success).toBe(false);
      expect(faqOrderSchema.safeParse({}).success).toBe(false);
    });
  });

  describe("editing", () => {
    const edit = (id: string, expectedUpdatedAt: string, patch: Record<string, string>) =>
      updateFaq(deps(), context(), id, faqUpdateSchema.parse({ ...texts("A"), ...patch, expectedUpdatedAt }));

    it("replaces the texts and lists the changed fields in the audit summary", async () => {
      const faq = await create("A");
      const saved = await edit(faq.id, faq.updatedAt, { answerEn: "A new answer" });
      expect(saved).toMatchObject({ id: faq.id, position: 1, answerEn: "A new answer" });
      expect(saved.updatedAt).not.toBe(faq.updatedAt);
      const events = await audit();
      expect(events.at(-1)).toMatchObject({ action: "faq.update", entity_id: faq.id, change_summary: { changed: ["answerEn"] } });
      expect(JSON.stringify(events.at(-1))).not.toContain("A new answer");
    });

    it("answers 409 stale_content with the current entry and changes nothing when another admin saved first", async () => {
      const faq = await create("A");
      await edit(faq.id, faq.updatedAt, { questionEn: "First save" });
      const error = await failure(edit(faq.id, faq.updatedAt, { questionEn: "Second save" }));
      expect(error).toMatchObject({ statusCode: 409, data: { code: "stale_content", current: { id: faq.id, questionEn: "First save" } } });
      expect(await order()).toEqual(["First save"]);
    });

    it("saves an unchanged entry without writing or auditing", async () => {
      const faq = await create("A");
      const before = (await audit()).length;
      const saved = await edit(faq.id, faq.updatedAt, {});
      expect(saved.updatedAt).toBe(faq.updatedAt);
      expect(await audit()).toHaveLength(before);
    });

    it("answers 404 for an entry deleted meanwhile", async () => {
      const faq = await create("A");
      await deleteFaq(deps(), context(), faq.id);
      expect(await failure(edit(faq.id, faq.updatedAt, {}))).toMatchObject({ statusCode: 404, data: { code: "not_found" } });
    });

    it("keeps an entry's version when only its position changes, so an open Edit dialog stays valid", async () => {
      const a = await create("A");
      const b = await create("B");
      await reorder([b.id, a.id]);
      const saved = await edit(a.id, a.updatedAt, { questionEn: "Still mine" });
      expect(saved).toMatchObject({ position: 2, questionEn: "Still mine" });
    });
  });

  describe("deleting", () => {
    it("removes the entry, keeps the others' order and audits its former position", async () => {
      await create("A");
      const b = await create("B");
      await create("C");
      await deleteFaq(deps(), context(), b.id);
      expect(await order()).toEqual(["Question A", "Question C"]);
      expect((await listFaqs(deps())).items.map((faq) => faq.position)).toEqual([1, 2]);
      expect((await audit()).at(-1)).toMatchObject({ action: "faq.delete", entity_id: b.id, change_summary: { position: 2, total: 2 } });
    });

    it("hides the public section once the last entry is deleted, and a second delete is 404", async () => {
      const faq = await create("A");
      await deleteFaq(deps(), context(), faq.id);
      expect(await buildFaqSection(deps())).toEqual({ entries: [] });
      expect((await getSiteInfo(deps())).hasFaqs).toBe(false);
      expect(await failure(deleteFaq(deps(), context(), faq.id))).toMatchObject({ statusCode: 404 });
    });
  });

  describe("reordering", () => {
    it("persists the complete new order for the landing and audits only the entries that moved", async () => {
      const a = await create("A");
      const b = await create("B");
      const c = await create("C");
      const result = await reorder([b.id, c.id, a.id]);
      expect(result.items.map((faq) => [faq.questionEn, faq.position])).toEqual([["Question B", 1], ["Question C", 2], ["Question A", 3]]);
      expect((await buildFaqSection(deps())).entries.map((entry) => entry.id)).toEqual([b.id, c.id, a.id]);
      expect((await audit()).at(-1)).toMatchObject({
        action: "faq.reorder",
        entity_id: null,
        change_summary: { count: 3, moved: [{ id: b.id, from: 2, to: 1 }, { id: c.id, from: 3, to: 2 }, { id: a.id, from: 1, to: 3 }] },
      });
    });

    it("answers 409 stale_order with the current list when an entry was added or deleted meanwhile", async () => {
      const a = await create("A");
      const b = await create("B");
      const c = await create("C");
      await deleteFaq(deps(), context(), c.id);
      const error = await failure(reorder([b.id, a.id, c.id]));
      expect(error).toMatchObject({ statusCode: 409, data: { code: "stale_order" } });
      expect((error!.data.current as { items: { id: string }[] }).items.map((faq) => faq.id)).toEqual([a.id, b.id]);
      const added = await create("D");
      expect(await failure(reorder([b.id, a.id]))).toMatchObject({ statusCode: 409, data: { code: "stale_order" } });
      expect(await order()).toEqual(["Question A", "Question B", "Question D"]);
      expect(added.position).toBe(3);
    });

    it("writes and audits nothing for the same order", async () => {
      const a = await create("A");
      const b = await create("B");
      const before = (await audit()).length;
      await reorder([a.id, b.id]);
      expect(await audit()).toHaveLength(before);
    });

    it("appends after a reorder that closed a gap left by a delete", async () => {
      const a = await create("A");
      const b = await create("B");
      const c = await create("C");
      await deleteFaq(deps(), context(), a.id);
      await reorder([c.id, b.id]);
      await create("D");
      expect(await order()).toEqual(["Question C", "Question B", "Question D"]);
    });
  });
});
