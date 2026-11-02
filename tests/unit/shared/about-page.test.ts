import { describe, expect, it } from "vitest";
import { aboutAlternates, aboutDescription, absoluteUrl, localizedAbout } from "../../../shared/utils/about-page";
import type { PublicAbout } from "../../../shared/schemas/admin-shop-content";

describe("aboutDescription", () => {
  it("keeps a short excerpt and collapses its line breaks", () => {
    expect(aboutDescription("One\n\ntwo   three")).toBe("One two three");
  });

  it("keeps exactly 160 characters", () => {
    const text = "a".repeat(160);
    expect(aboutDescription(text)).toBe(text);
  });

  it("cuts a 400-character excerpt at a word boundary within 160 characters", () => {
    const text = Array.from({ length: 80 }, () => "word").join(" ");
    const cut = aboutDescription(text);
    expect(cut.length).toBeLessThanOrEqual(160);
    expect(cut.endsWith("word")).toBe(true);
    expect(text.startsWith(cut)).toBe(true);
    expect(text[cut.length]).toBe(" ");
  });

  it("does not drop a word that ends exactly at the limit", () => {
    const text = `${"a".repeat(159)} next`;
    expect(aboutDescription(text)).toBe("a".repeat(159));
    const exact = `${"a".repeat(155)} word more`;
    expect(aboutDescription(exact)).toBe(`${"a".repeat(155)} word`);
  });

  it("hard-cuts a single long word", () => {
    expect(aboutDescription("x".repeat(300))).toHaveLength(160);
  });

  it("cuts Persian text at a space too", () => {
    const text = Array.from({ length: 60 }, () => "داستان").join(" ");
    const cut = aboutDescription(text);
    expect(cut.length).toBeLessThanOrEqual(160);
    expect(cut.endsWith("داستان")).toBe(true);
  });
});

describe("aboutAlternates", () => {
  it("is the reciprocal pair plus x-default", () => {
    expect(aboutAlternates("https://shop.test/")).toEqual([
      { hreflang: "fa-IR", href: "https://shop.test/about" },
      { hreflang: "en", href: "https://shop.test/en/about" },
      { hreflang: "x-default", href: "https://shop.test/about" },
    ]);
  });
});

describe("localizedAbout", () => {
  const full: PublicAbout = {
    published: true,
    excerpt: { fa: "خلاصه", en: "Excerpt" },
    bodyHtml: { fa: "<p>متن</p>", en: "<p>Body</p>" },
    highlights: [{ title: { fa: "ت", en: "T" }, line: { fa: "خ", en: "L" } }],
    hero: { url: "/m/h.jpg", width: 600, height: 800, alt: { fa: "تصویر", en: "Image" } },
  };

  it("picks one language only", () => {
    expect(localizedAbout(full, "en")).toEqual({
      excerpt: "Excerpt",
      bodyHtml: "<p>Body</p>",
      highlights: [{ title: "T", line: "L" }],
      hero: { url: "/m/h.jpg", width: 600, height: 800, alt: "Image" },
    });
    expect(localizedAbout(full, "fa")?.excerpt).toBe("خلاصه");
  });

  it("omits the hero and highlights when absent", () => {
    const { hero: _hero, highlights: _highlights, ...bare } = full;
    expect(localizedAbout(bare, "en")).toEqual({ excerpt: "Excerpt", bodyHtml: "<p>Body</p>", highlights: [] });
  });

  it("is null before the first save or without data", () => {
    expect(localizedAbout({ published: false }, "en")).toBeNull();
    expect(localizedAbout(undefined, "fa")).toBeNull();
  });
});

describe("absoluteUrl", () => {
  it("keeps an absolute URL and resolves a path against the origin", () => {
    expect(absoluteUrl("https://cdn.test/a.jpg", "https://shop.test")).toBe("https://cdn.test/a.jpg");
    expect(absoluteUrl("/media/a.jpg", "https://shop.test/")).toBe("https://shop.test/media/a.jpg");
  });
});
