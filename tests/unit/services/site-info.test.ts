// @vitest-environment node
import { describe, expect, it } from "vitest";
import { siteInfoSchema } from "../../../shared/schemas/site-info";
import { toSiteInfo, type SiteInfoSource } from "../../../server/services/site-info.service";

const empty: SiteInfoSource = { contact: null, links: [], faqCount: 0, hasBlogArticles: { fa: false, en: false } };
const noBlog = { fa: false, en: false };
const contact = (overrides: Partial<NonNullable<SiteInfoSource["contact"]>> = {}) => ({
  supportPhone: null,
  supportEmail: null,
  businessHoursFa: null,
  businessHoursEn: null,
  physicalAddressFa: null,
  physicalAddressEn: null,
  mapsUrl: null,
  ...overrides,
});

describe("toSiteInfo", () => {
  it("is just hasFaqs:false and hasBlogArticles:{fa:false,en:false} when nothing is configured", () => {
    expect(toSiteInfo(empty)).toEqual({ hasFaqs: false, hasBlogArticles: noBlog });
  });

  it("returns only the phone when only a phone is configured", () => {
    expect(toSiteInfo({ ...empty, contact: contact({ supportPhone: "02112345678" }) })).toEqual({
      contact: { phone: "02112345678" },
      hasFaqs: false,
      hasBlogArticles: noBlog,
    });
  });

  it("treats blank strings as unset and omits an empty contact", () => {
    expect(toSiteInfo({ ...empty, contact: contact({ supportPhone: "  ", businessHoursEn: "" }) })).toEqual({ hasFaqs: false, hasBlogArticles: noBlog });
  });

  it("omits a locale that is missing and never substitutes the other one", () => {
    const info = toSiteInfo({ ...empty, contact: contact({ businessHoursEn: "9-5", physicalAddressFa: "تهران" }) });
    expect(info.contact).toEqual({ hours: { en: "9-5" }, address: { fa: "تهران" } });
  });

  it("serves the maps link only while an address exists", () => {
    const maps = "https://maps.example/p/1";
    expect(toSiteInfo({ ...empty, contact: contact({ mapsUrl: maps }) })).toEqual({ hasFaqs: false, hasBlogArticles: noBlog });
    expect(toSiteInfo({ ...empty, contact: contact({ mapsUrl: maps, physicalAddressEn: "Tehran" }) }).contact).toEqual({ address: { en: "Tehran" }, mapsUrl: maps });
    expect(toSiteInfo({ ...empty, contact: contact({ mapsUrl: maps, physicalAddressFa: "تهران" }) }).contact).toEqual({ address: { fa: "تهران" }, mapsUrl: maps });
  });

  it("drops a maps link that is not http(s), and keeps the rest", () => {
    const info = toSiteInfo({ ...empty, contact: contact({ mapsUrl: "javascript:alert(1)", physicalAddressEn: "Tehran" }) });
    expect(info.contact).toEqual({ address: { en: "Tehran" } });
  });

  it("groups links by position, drops empty groups and non-http(s) urls", () => {
    const info = toSiteInfo({
      ...empty,
      faqCount: 2,
      links: [
        { group: "social", platform: "Instagram", url: "https://instagram.com/x", position: 1 },
        { group: "social", platform: "Telegram", url: "https://t.me/x", position: 0 },
        { group: "messaging", platform: "Bad", url: "javascript:alert(1)", position: 0 },
      ],
    });
    expect(info.links).toEqual({
      social: [
        { platform: "Telegram", url: "https://t.me/x" },
        { platform: "Instagram", url: "https://instagram.com/x" },
      ],
    });
    expect(info.hasFaqs).toBe(true);
  });

  it("omits links entirely when every link is invalid", () => {
    const info = toSiteInfo({ ...empty, links: [{ group: "social", platform: "X", url: "ftp://x", position: 0 }] });
    expect(info).toEqual({ hasFaqs: false, hasBlogArticles: noBlog });
  });

  it("exposes per-locale hasBlogArticles flags", () => {
    expect(toSiteInfo({ ...empty, hasBlogArticles: { fa: true, en: false } }).hasBlogArticles).toEqual({ fa: true, en: false });
  });

  it("always satisfies the shared response schema", () => {
    const info = toSiteInfo({
      contact: contact({ supportEmail: "a@b.co", businessHoursFa: "ی" }),
      links: [{ group: "messaging", platform: "WhatsApp", url: "https://wa.me/1", position: 0 }],
      faqCount: 1,
    });
    expect(siteInfoSchema.parse(info)).toEqual(info);
  });
});
