import { describe, expect, it } from "vitest";
import { siteInfoVisibility, localizedContact } from "~~/shared/utils/site-info";

describe("siteInfoVisibility", () => {
  it("hides everything when the feed is absent or failed", () => {
    expect(siteInfoVisibility(undefined)).toEqual({ contact: false, social: false, faq: false });
  });

  it("shows Contact for any contact field or any messaging link", () => {
    expect(siteInfoVisibility({ contact: { email: "a@b.co" }, hasFaqs: false }).contact).toBe(true);
    expect(
      siteInfoVisibility({ links: { messaging: [{ platform: "WhatsApp", url: "https://wa.me/1" }] }, hasFaqs: false }).contact,
    ).toBe(true);
  });

  it("shows Social profiles only for social links, and FAQ only for hasFaqs", () => {
    const social = siteInfoVisibility({ links: { social: [{ platform: "X", url: "https://x.com/a" }] }, hasFaqs: true });
    expect(social).toEqual({ contact: false, social: true, faq: true });
  });
});

describe("localizedContact", () => {
  it("picks the active locale's hours and address without falling back to the other", () => {
    const info = { contact: { hours: { en: "9-5" }, address: { fa: "تهران" } }, hasFaqs: false };
    expect(localizedContact(info, "fa")).toEqual({ address: "تهران" });
    expect(localizedContact(info, "en")).toEqual({ hours: "9-5" });
  });

  it("gives the maps link only beside the active language's address", () => {
    const info = { contact: { address: { en: "Tehran" }, mapsUrl: "https://maps.example/p/1" }, hasFaqs: false };
    expect(localizedContact(info, "en")).toEqual({ address: "Tehran", mapsUrl: "https://maps.example/p/1" });
    expect(localizedContact(info, "fa")).toEqual({});
  });
});
