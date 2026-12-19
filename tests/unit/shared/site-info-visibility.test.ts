import { describe, expect, it } from "vitest";
import { siteInfoVisibility, localizedContact } from "~~/shared/utils/site-info";

describe("siteInfoVisibility", () => {
  it("hides everything when the feed is absent or failed", () => {
    expect(siteInfoVisibility(undefined)).toEqual({
      contact: false,
      social: false,
      faq: false,
      blog: { fa: false, en: false },
    });
  });

  it("shows Contact for any contact field or any messaging link", () => {
    expect(
      siteInfoVisibility({ contact: { email: "a@b.co" }, hasFaqs: false, hasBlogArticles: { fa: false, en: false } }).contact,
    ).toBe(true);
    expect(
      siteInfoVisibility({
        links: { messaging: [{ platform: "WhatsApp", url: "https://wa.me/1" }] },
        hasFaqs: false,
        hasBlogArticles: { fa: false, en: false },
      }).contact,
    ).toBe(true);
  });

  it("shows Social profiles only for social links, FAQ only for hasFaqs, and Blog per locale", () => {
    const social = siteInfoVisibility({
      links: { social: [{ platform: "X", url: "https://x.com/a" }] },
      hasFaqs: true,
      hasBlogArticles: { fa: true, en: false },
    });
    expect(social).toEqual({
      contact: false,
      social: true,
      faq: true,
      blog: { fa: true, en: false },
    });
  });
});

describe("localizedContact", () => {
  it("picks the active locale's hours and address without falling back to the other", () => {
    const info = { contact: { hours: { en: "9-5" }, address: { fa: "تهران" } }, hasFaqs: false, hasBlogArticles: { fa: false, en: false } };
    expect(localizedContact(info, "fa")).toEqual({ address: "تهران" });
    expect(localizedContact(info, "en")).toEqual({ hours: "9-5" });
  });

  it("gives the maps link only beside the active language's address", () => {
    const info = { contact: { address: { en: "Tehran" }, mapsUrl: "https://maps.example/p/1" }, hasFaqs: false, hasBlogArticles: { fa: false, en: false } };
    expect(localizedContact(info, "en")).toEqual({ address: "Tehran", mapsUrl: "https://maps.example/p/1" });
    expect(localizedContact(info, "fa")).toEqual({});
  });
});
