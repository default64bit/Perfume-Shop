// @vitest-environment node
import { describe, expect, it } from "vitest";
import { siteInfoSchema } from "../../../shared/schemas/site-info";
import { toSiteInfo, type SiteInfoSource } from "../../../server/services/site-info.service";

const empty: SiteInfoSource = { contact: null, links: [], faqCount: 0 };
const contact = (overrides: Partial<NonNullable<SiteInfoSource["contact"]>> = {}) => ({
  supportPhone: null,
  supportEmail: null,
  businessHoursFa: null,
  businessHoursEn: null,
  physicalAddressFa: null,
  physicalAddressEn: null,
  ...overrides,
});

describe("toSiteInfo", () => {
  it("is just hasFaqs:false when nothing is configured", () => {
    expect(toSiteInfo(empty)).toEqual({ hasFaqs: false });
  });

  it("returns only the phone when only a phone is configured", () => {
    expect(toSiteInfo({ ...empty, contact: contact({ supportPhone: "02112345678" }) })).toEqual({
      contact: { phone: "02112345678" },
      hasFaqs: false,
    });
  });

  it("treats blank strings as unset and omits an empty contact", () => {
    expect(toSiteInfo({ ...empty, contact: contact({ supportPhone: "  ", businessHoursEn: "" }) })).toEqual({ hasFaqs: false });
  });

  it("omits a locale that is missing and never substitutes the other one", () => {
    const info = toSiteInfo({ ...empty, contact: contact({ businessHoursEn: "9-5", physicalAddressFa: "تهران" }) });
    expect(info.contact).toEqual({ hours: { en: "9-5" }, address: { fa: "تهران" } });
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
    expect(info).toEqual({ hasFaqs: false });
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
