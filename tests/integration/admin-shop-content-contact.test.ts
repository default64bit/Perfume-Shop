// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { contactSaveSchema, type ContactSaveBody } from "../../shared/schemas/admin-shop-content";
import { getContact, saveContact } from "../../server/services/admin-shop-content.service";
import { getSiteInfo } from "../../server/services/site-info.service";
import { dbSuite, useCatalogFixtures } from "./support/catalog-fixtures";

// Real-PostgreSQL contract for the Contact document of the Shop content admin API (shop-content spec "Optional
// public contact information"; admin-shop-content spec "Saving, last editor and stale saves").
dbSuite("admin shop content: contact", () => {
  const fx = useCatalogFixtures();
  const deps = () => ({ db: fx.db });
  let adminId: string;
  const context = () => ({ actorUserId: adminId, correlationId: "req-1" });
  const failure = (promise: Promise<unknown>) => promise.then(() => null, (error: { statusCode: number; data: { code: string; current?: Record<string, unknown> } }) => error);
  const audit = () => fx.q("SELECT * FROM admin_audit_events WHERE entity_type = 'shop_contact' ORDER BY created_at, id");

  beforeEach(async () => {
    await fx.q("DELETE FROM shop_contact_links");
    await fx.q(
      "UPDATE shop_contact SET support_phone = NULL, support_email = NULL, business_hours_fa = NULL, business_hours_en = NULL, physical_address_fa = NULL, physical_address_en = NULL, maps_url = NULL, updated_by = NULL, updated_at = '2026-01-01T00:00:00Z' WHERE id = 1",
    );
    adminId = (await fx.q("INSERT INTO users (phone_e164, phone_verified_at, given_name, family_name) VALUES ('+989129990011', now(), 'Mina', 'Rad') RETURNING id"))[0]!.id as string;
  });
  // The fixture clears users before each test, and the singleton row restricts that while it names an editor.
  afterEach(async () => {
    await fx.q("UPDATE shop_contact SET updated_by = NULL WHERE id = 1");
  });

  /** Saves through the same Zod schema the route uses, defaulting to the version currently stored. */
  const save = async (fields: Record<string, unknown> = {}, expectedUpdatedAt?: string) => {
    const body = contactSaveSchema.parse({ expectedUpdatedAt: expectedUpdatedAt ?? (await getContact(deps())).updatedAt, ...fields }) satisfies ContactSaveBody;
    return saveContact(deps(), context(), body);
  };
  const link = (platform: string, url = `https://example.com/${platform.toLowerCase()}`) => ({ platform, url });

  describe("reading", () => {
    it("shows an unconfigured shop as nulls and empty lists", async () => {
      expect(await getContact(deps())).toMatchObject({ email: null, phone: null, hoursFa: null, hoursEn: null, addressFa: null, addressEn: null, mapsUrl: null, messagingLinks: [], socialLinks: [], updatedByName: null, configured: false });
    });
  });

  describe("saving", () => {
    it("stores every field and both link lists in the order sent, and reports the editor", async () => {
      const saved = await save({
        email: "hello@shop.example",
        phone: "+98 21 1234 5678",
        hoursFa: "شنبه تا پنج‌شنبه\n۹ تا ۱۷",
        hoursEn: "Sat-Thu 9-17",
        addressFa: "تهران، خیابان ولیعصر",
        addressEn: "Valiasr St, Tehran",
        mapsUrl: "https://maps.example/p/1",
        messagingLinks: [link("WhatsApp"), link("Telegram")],
        socialLinks: [link("Instagram"), link("X")],
      });
      expect(saved).toMatchObject({
        email: "hello@shop.example",
        phone: "+98 21 1234 5678",
        hoursFa: "شنبه تا پنج‌شنبه\n۹ تا ۱۷",
        addressEn: "Valiasr St, Tehran",
        mapsUrl: "https://maps.example/p/1",
        messagingLinks: [link("WhatsApp"), link("Telegram")],
        socialLinks: [link("Instagram"), link("X")],
        updatedByName: "Mina Rad",
        configured: true,
      });
      expect(await getContact(deps())).toEqual(saved);
    });

    it("replaces the lists as sent, so a removed or reordered link is gone", async () => {
      await save({ messagingLinks: [link("A"), link("B"), link("C")], socialLinks: [link("X")] });
      const saved = await save({ messagingLinks: [link("C"), link("A")], socialLinks: [] });
      expect(saved.messagingLinks.map((row) => row.platform)).toEqual(["C", "A"]);
      expect(saved.socialLinks).toEqual([]);
    });

    it("accepts a fully empty save and clears everything", async () => {
      await save({ email: "a@b.co", phone: "02112345", hoursEn: "9-5", mapsUrl: "https://m.example/x", messagingLinks: [link("T")] });
      const saved = await save({});
      expect(saved).toMatchObject({ email: null, phone: null, hoursEn: null, mapsUrl: null, messagingLinks: [], configured: false });
    });

    it("moves the version on every save that changes anything, links included", async () => {
      const before = (await getContact(deps())).updatedAt;
      const afterLinks = (await save({ socialLinks: [link("X")] })).updatedAt;
      expect(afterLinks > before).toBe(true);
      const afterText = (await save({ socialLinks: [link("X")], hoursEn: "9-5" })).updatedAt;
      expect(afterText > afterLinks).toBe(true);
    });

    it("keeps a platform label usable in both groups", async () => {
      const saved = await save({ messagingLinks: [link("Telegram")], socialLinks: [link("Telegram")] });
      expect(saved.messagingLinks).toHaveLength(1);
      expect(saved.socialLinks).toHaveLength(1);
    });
  });

  describe("duplicate platform labels", () => {
    it("are refused by the schema with a friendly error, regardless of case", () => {
      const result = contactSaveSchema.safeParse({ expectedUpdatedAt: "2026-01-01T00:00:00Z", socialLinks: [link("Instagram"), link("INSTAGRAM")] });
      expect(result.success ? [] : result.error.issues.map((issue) => `${issue.path.join(".")}:${issue.message}`)).toEqual(["socialLinks.1.platform:duplicate"]);
    });

    it("are refused by the database as a backstop, ignoring case, within one group", async () => {
      await fx.q("INSERT INTO shop_contact_links (\"group\", platform, url) VALUES ('social', 'Instagram', 'https://i.example')");
      await expect(fx.q("INSERT INTO shop_contact_links (\"group\", platform, url) VALUES ('social', 'instagram', 'https://j.example')")).rejects.toThrow(/shop_contact_links_platform_unique/);
      await fx.q("INSERT INTO shop_contact_links (\"group\", platform, url) VALUES ('messaging', 'instagram', 'https://j.example')");
    });
  });

  describe("database constraints behind the schema", () => {
    it("refuse a maps link that is not http(s) or is longer than 2,000 characters", async () => {
      await expect(fx.q("UPDATE shop_contact SET maps_url = 'javascript:alert(1)' WHERE id = 1")).rejects.toThrow(/shop_contact_maps_url_scheme/);
      await expect(fx.q("UPDATE shop_contact SET maps_url = $1 WHERE id = 1", [`https://m.example/${"a".repeat(2000)}`])).rejects.toThrow(/shop_contact_maps_url_scheme/);
      await fx.q("UPDATE shop_contact SET maps_url = $1 WHERE id = 1", [`https://m.example/${"a".repeat(2000 - 18)}`]);
    });
  });

  describe("concurrency", () => {
    it("answers 409 stale_content with the current values when the record moved on, and changes nothing", async () => {
      const loaded = await getContact(deps());
      await save({ phone: "02112345", messagingLinks: [link("A")] }, loaded.updatedAt);
      const error = await failure(save({ phone: "09123456789", socialLinks: [link("B")] }, loaded.updatedAt));
      expect(error).toMatchObject({ statusCode: 409, data: { code: "stale_content", current: { phone: "02112345", messagingLinks: [link("A")] } } });
      expect(await getContact(deps())).toMatchObject({ phone: "02112345", messagingLinks: [link("A")], socialLinks: [] });
      expect(await audit()).toHaveLength(1);
    });

    it("lets only one of two saves from the same version win", async () => {
      const loaded = await getContact(deps());
      const results = await Promise.all([failure(save({ phone: "02111111" }, loaded.updatedAt)), failure(save({ phone: "02122222" }, loaded.updatedAt))]);
      expect(results.filter((error) => error?.data.code === "stale_content")).toHaveLength(1);
      expect(await audit()).toHaveLength(1);
    });
  });

  describe("audit", () => {
    it("writes one event in the same transaction with old and new for phone, email and maps URL", async () => {
      await save({ phone: "02112345", email: "a@shop.example" });
      await save({ phone: "09123456789", email: "a@shop.example", mapsUrl: "https://m.example/x", addressEn: "Tehran" });
      const [first, second] = await audit();
      expect(first).toMatchObject({ action: "shop_contact.update", entity_type: "shop_contact", entity_id: "1", actor_user_id: adminId, outcome: "success", correlation_id: "req-1" });
      expect(first!.change_summary).toEqual({ old: { phone: null, email: null }, new: { phone: "02112345", email: "a@shop.example" } });
      expect(second!.change_summary).toEqual({ old: { phone: "02112345", mapsUrl: null }, new: { phone: "09123456789", mapsUrl: "https://m.example/x" }, address: ["en"] });
    });

    it("records only flags, counts and platform names for hours, address and the link lists, never their text or URLs", async () => {
      await save({ hoursFa: "شنبه ۹ تا ۱۷", hoursEn: "Secret hours", addressFa: "آدرس محرمانه", messagingLinks: [link("Telegram"), link("WhatsApp", "https://wa.me/989121234567")], socialLinks: [link("Instagram")] });
      const [event] = await audit();
      expect(event!.change_summary).toEqual({
        hours: ["fa", "en"],
        address: ["fa"],
        messaging: { count: 2, platforms: ["Telegram", "WhatsApp"] },
        social: { count: 1, platforms: ["Instagram"] },
      });
      const text = JSON.stringify(event!.change_summary);
      for (const secret of ["Secret hours", "شنبه", "آدرس", "wa.me", "989121234567", "example.com"]) expect(text).not.toContain(secret);
    });

    it("lists only the list that changed", async () => {
      await save({ socialLinks: [link("X")] });
      await save({ socialLinks: [link("X")], messagingLinks: [link("Telegram")] });
      const events = await audit();
      expect(events[1]!.change_summary).toEqual({ messaging: { count: 1, platforms: ["Telegram"] } });
    });

    it("writes nothing and keeps the version when a save changes nothing", async () => {
      await save({ phone: "02112345", messagingLinks: [link("A")] });
      const before = await getContact(deps());
      const saved = await save({ phone: "02112345", messagingLinks: [link("A")] }, before.updatedAt);
      expect(saved.updatedAt).toBe(before.updatedAt);
      expect(await audit()).toHaveLength(1);
    });

    it("rolls the whole save back, event included, when the write fails", async () => {
      await save({ socialLinks: [link("X")] });
      const loaded = await getContact(deps());
      // A duplicate that the schema would refuse reaches the database: nothing of the save may remain.
      const body = { ...contactSaveSchema.parse({ expectedUpdatedAt: loaded.updatedAt, phone: "02199999" }), messagingLinks: [link("A"), link("a")] };
      expect(await failure(saveContact(deps(), context(), body))).not.toBeNull();
      expect(await getContact(deps())).toEqual(loaded);
      expect(await audit()).toHaveLength(1);
    });
  });

  describe("the public site-info feed", () => {
    it("serves the saved values, the maps link only with an address, and nothing that is unset", async () => {
      expect(await getSiteInfo(deps())).toEqual({ hasFaqs: false });
      await save({ email: "hello@shop.example", mapsUrl: "https://maps.example/p/1", socialLinks: [link("Instagram")] });
      expect(await getSiteInfo(deps())).toEqual({ contact: { email: "hello@shop.example" }, links: { social: [link("Instagram")] }, hasFaqs: false });
      await save({ email: "hello@shop.example", mapsUrl: "https://maps.example/p/1", addressEn: "Tehran", hoursFa: "۹ تا ۱۷", socialLinks: [link("Instagram")] });
      expect(await getSiteInfo(deps())).toEqual({
        contact: { email: "hello@shop.example", hours: { fa: "۹ تا ۱۷" }, address: { en: "Tehran" }, mapsUrl: "https://maps.example/p/1" },
        links: { social: [link("Instagram")] },
        hasFaqs: false,
      });
    });

    it("shows an edit straight away to the next read", async () => {
      await save({ phone: "02112345" });
      await save({ phone: "02199999" });
      expect((await getSiteInfo(deps())).contact?.phone).toBe("02199999");
    });
  });
});
