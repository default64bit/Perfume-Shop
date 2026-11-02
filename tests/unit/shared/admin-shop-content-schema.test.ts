import { describe, expect, it } from "vitest";
import {
  CONTACT_ADDRESS_MAX,
  CONTACT_EMAIL_MAX,
  CONTACT_HOURS_MAX,
  CONTACT_LINK_PLATFORM_MAX,
  CONTACT_LINK_URL_MAX,
  CONTACT_MAPS_URL_MAX,
  CONTACT_MESSAGING_LINKS_MAX,
  CONTACT_SOCIAL_LINKS_MAX,
  aboutSaveSchema,
  contactSaveSchema,
} from "../../../shared/schemas/admin-shop-content";

const expectedUpdatedAt = "2026-10-26T10:00:00.000Z";
const parse = (body: Record<string, unknown> = {}) => contactSaveSchema.safeParse({ expectedUpdatedAt, ...body });
const issues = (result: ReturnType<typeof parse>) => (result.success ? [] : result.error.issues.map((issue) => `${issue.path.join(".")}:${issue.message}`));
const links = (count: number) => Array.from({ length: count }, (_, i) => ({ platform: `P${i}`, url: `https://example.com/${i}` }));

// shop-content spec "Optional public contact information": every limit at, just below and just above its boundary.
describe("contact save body", () => {
  it("accepts a fully empty save and stores blanks as null", () => {
    const result = parse({ email: "  ", phone: null, hoursEn: "\n", mapsUrl: "" });
    expect(result.success).toBe(true);
    expect(result.success && result.data).toMatchObject({ email: null, phone: null, hoursFa: null, hoursEn: null, addressFa: null, addressEn: null, mapsUrl: null, messagingLinks: [], socialLinks: [] });
  });

  it("needs the version the admin loaded", () => {
    expect(issues(contactSaveSchema.safeParse({}))).toContain("expectedUpdatedAt:required");
    expect(issues(parse({ expectedUpdatedAt: "yesterday" }))).toContain("expectedUpdatedAt:invalid");
  });

  describe("email", () => {
    it("accepts a valid address up to 120 characters and rejects 121", () => {
      const at = (length: number) => `${"a".repeat(length - "@b.co".length)}@b.co`;
      expect(parse({ email: at(CONTACT_EMAIL_MAX) }).success).toBe(true);
      expect(issues(parse({ email: at(CONTACT_EMAIL_MAX + 1) }))).toContain("email:too_long");
    });
    it("rejects bad syntax", () => {
      expect(issues(parse({ email: "not-an-email" }))).toContain("email:invalid");
      expect(issues(parse({ email: "a b@c.co" }))).toContain("email:invalid");
    });
  });

  describe("phone", () => {
    it("is kept as typed, in any digit script, 5 to 25 characters", () => {
      for (const phone of ["02112345", "+98 21 1234 5678", "(021) 1234-5678", "۰۲۱-۱۲۳۴۵۶۷۸", "12345"]) expect(parse({ phone }).success, phone).toBe(true);
      expect(parse({ phone: "1".repeat(25) }).success).toBe(true);
    });
    it("rejects fewer than 5 or more than 25 characters", () => {
      expect(issues(parse({ phone: "1234" }))).toContain("phone:too_short");
      expect(issues(parse({ phone: "1".repeat(26) }))).toContain("phone:too_long");
    });
    it("rejects letters, other symbols and fewer than 3 digits", () => {
      expect(issues(parse({ phone: "0211234abc" }))).toContain("phone:invalid");
      expect(issues(parse({ phone: "021#1234" }))).toContain("phone:invalid");
      expect(issues(parse({ phone: "+ - ( ) +" }))).toContain("phone:invalid");
      expect(issues(parse({ phone: "+1 2 --" }))).toContain("phone:invalid");
    });
  });

  describe("hours and address", () => {
    it("accept up to 300 and 500 characters per language and reject one more", () => {
      expect(parse({ hoursFa: "ی".repeat(CONTACT_HOURS_MAX), hoursEn: "h".repeat(CONTACT_HOURS_MAX), addressFa: "ا".repeat(CONTACT_ADDRESS_MAX), addressEn: "a".repeat(CONTACT_ADDRESS_MAX) }).success).toBe(true);
      expect(issues(parse({ hoursFa: "ی".repeat(CONTACT_HOURS_MAX + 1) }))).toContain("hoursFa:too_long");
      expect(issues(parse({ hoursEn: "h".repeat(CONTACT_HOURS_MAX + 1) }))).toContain("hoursEn:too_long");
      expect(issues(parse({ addressFa: "ا".repeat(CONTACT_ADDRESS_MAX + 1) }))).toContain("addressFa:too_long");
      expect(issues(parse({ addressEn: "a".repeat(CONTACT_ADDRESS_MAX + 1) }))).toContain("addressEn:too_long");
    });
    it("keep line breaks but reject other control characters", () => {
      const result = parse({ hoursEn: "Sat-Thu 9-17\r\nFri closed" });
      expect(result.success && result.data.hoursEn).toBe("Sat-Thu 9-17\nFri closed");
      expect(issues(parse({ addressEn: "Tehran\u0007" }))).toContain("addressEn:invalid");
    });
  });

  describe("maps link", () => {
    const url = (length: number) => `https://m.example/${"a".repeat(length - "https://m.example/".length)}`;
    it("accepts http(s) up to 2,000 characters and rejects 2,001", () => {
      expect(parse({ mapsUrl: "http://maps.example/p" }).success).toBe(true);
      expect(parse({ mapsUrl: url(CONTACT_MAPS_URL_MAX) }).success).toBe(true);
      expect(issues(parse({ mapsUrl: url(CONTACT_MAPS_URL_MAX + 1) }))).toContain("mapsUrl:too_long");
    });
    it("rejects other protocols, relative, protocol-relative, hostless and spaced values", () => {
      for (const mapsUrl of ["javascript:alert(1)", "ftp://x.example", "/maps", "//maps.example", "https:///x", "https://a b.example", "maps.example"]) {
        expect(issues(parse({ mapsUrl })), mapsUrl).toContain("mapsUrl:invalid");
      }
    });
  });

  describe("link lists", () => {
    it("accept 6 messaging and 8 social links and reject one more", () => {
      expect(parse({ messagingLinks: links(CONTACT_MESSAGING_LINKS_MAX), socialLinks: links(CONTACT_SOCIAL_LINKS_MAX) }).success).toBe(true);
      expect(issues(parse({ messagingLinks: links(CONTACT_MESSAGING_LINKS_MAX + 1) }))).toContain("messagingLinks:too_many");
      expect(issues(parse({ socialLinks: links(CONTACT_SOCIAL_LINKS_MAX + 1) }))).toContain("socialLinks:too_many");
    });
    it("hold a platform of 1 to 40 characters and an http(s) url up to 500", () => {
      const row = (platform: string, url: string) => parse({ socialLinks: [{ platform, url }] });
      expect(row("P".repeat(CONTACT_LINK_PLATFORM_MAX), `https://e.example/${"a".repeat(CONTACT_LINK_URL_MAX - 18)}`).success).toBe(true);
      expect(issues(row("", "https://e.example"))).toContain("socialLinks.0.platform:required");
      expect(issues(row("P".repeat(CONTACT_LINK_PLATFORM_MAX + 1), "https://e.example"))).toContain("socialLinks.0.platform:too_long");
      expect(issues(row("X", `https://e.example/${"a".repeat(CONTACT_LINK_URL_MAX - 17)}`))).toContain("socialLinks.0.url:too_long");
      expect(issues(row("X", "javascript:alert(1)"))).toContain("socialLinks.0.url:invalid");
      expect(issues(row("X", ""))).toContain("socialLinks.0.url:required");
    });
    it("reject a duplicate platform in the same group regardless of case, on the later row", () => {
      const rows = [
        { platform: "Telegram", url: "https://t.me/a" },
        { platform: "Other", url: "https://o.example" },
        { platform: " telegram ", url: "https://t.me/b" },
      ];
      expect(issues(parse({ messagingLinks: rows }))).toEqual(["messagingLinks.2.platform:duplicate"]);
    });
    it("allow the same platform in the two different groups", () => {
      const row = [{ platform: "Telegram", url: "https://t.me/a" }];
      expect(parse({ messagingLinks: row, socialLinks: row }).success).toBe(true);
    });
  });
});

// shop-content spec "Bilingual About content": every limit at and beyond its boundary, one shared schema for the editor and the API.
describe("about save body", () => {
  const document = {
    excerptFa: "ا".repeat(20),
    excerptEn: "x".repeat(20),
    bodyHtmlFa: "<p>متن</p>",
    bodyHtmlEn: "<p>text</p>",
  };
  const parseAbout = (body: Record<string, unknown> = {}) => aboutSaveSchema.safeParse({ expectedUpdatedAt, ...document, ...body });
  const aboutIssues = (result: ReturnType<typeof parseAbout>) => (result.success ? [] : result.error.issues.map((issue) => `${issue.path.join(".")}:${issue.message}`));
  const highlight = (overrides: Record<string, string> = {}) => ({ titleFa: "ت", titleEn: "T", lineFa: "خ", lineEn: "L", ...overrides });

  it("accepts a complete document with no hero and no highlights", () => {
    const result = parseAbout();
    expect(result.success).toBe(true);
    expect(result.success && result.data.highlights).toEqual([]);
  });

  it("requires both excerpts and both bodies, trimmed", () => {
    expect(aboutIssues(aboutSaveSchema.safeParse({ expectedUpdatedAt }))).toEqual(expect.arrayContaining(["excerptFa:required", "excerptEn:required", "bodyHtmlFa:required", "bodyHtmlEn:required"]));
    expect(aboutIssues(parseAbout({ excerptEn: "   ", bodyHtmlFa: "  " }))).toEqual(expect.arrayContaining(["excerptEn:required", "bodyHtmlFa:required"]));
    expect(parseAbout({ excerptEn: `  ${"x".repeat(20)}  ` }).success && "x".repeat(20)).toBeTruthy();
  });

  it("limits each excerpt to 20 to 400 characters and keeps its line breaks", () => {
    expect(parseAbout({ excerptEn: "x".repeat(19) }).success).toBe(false);
    expect(aboutIssues(parseAbout({ excerptEn: "x".repeat(19) }))).toEqual(["excerptEn:too_short"]);
    expect(parseAbout({ excerptEn: "x".repeat(400) }).success).toBe(true);
    expect(aboutIssues(parseAbout({ excerptFa: "ا".repeat(401) }))).toEqual(["excerptFa:too_long"]);
    const multiline = parseAbout({ excerptEn: `${"x".repeat(10)}\r\n${"y".repeat(10)}` });
    expect(multiline.success && multiline.data.excerptEn).toBe(`${"x".repeat(10)}\n${"y".repeat(10)}`);
  });

  it("rejects control characters in the excerpt and the body", () => {
    expect(aboutIssues(parseAbout({ excerptEn: `${"x".repeat(20)}\u0007` }))).toEqual(["excerptEn:invalid"]);
    expect(aboutIssues(parseAbout({ bodyHtmlEn: "<p>a\u0000b</p>" }))).toEqual(["bodyHtmlEn:invalid"]);
    expect(parseAbout({ bodyHtmlEn: "<p>a</p>\n<p>b</p>\t" }).success).toBe(true);
  });

  it("refuses an absurdly large body before the sanitizer ever parses it", () => {
    expect(parseAbout({ bodyHtmlEn: "a".repeat(60_000) }).success).toBe(true);
    expect(aboutIssues(parseAbout({ bodyHtmlEn: "a".repeat(60_001) }))).toEqual(["bodyHtmlEn:too_long"]);
  });

  it("allows 0 to 3 highlights and no more", () => {
    expect(parseAbout({ highlights: [highlight(), highlight(), highlight()] }).success).toBe(true);
    expect(aboutIssues(parseAbout({ highlights: [highlight(), highlight(), highlight(), highlight()] }))).toEqual(["highlights:too_many"]);
  });

  it("limits a highlight title to 40 and its line to 120, both languages", () => {
    expect(parseAbout({ highlights: [highlight({ titleFa: "ت".repeat(40), titleEn: "T".repeat(40), lineFa: "خ".repeat(120), lineEn: "L".repeat(120) })] }).success).toBe(true);
    expect(aboutIssues(parseAbout({ highlights: [highlight({ titleEn: "T".repeat(41) })] }))).toEqual(["highlights.0.titleEn:too_long"]);
    expect(aboutIssues(parseAbout({ highlights: [highlight({ titleFa: "ت".repeat(41) })] }))).toEqual(["highlights.0.titleFa:too_long"]);
    expect(aboutIssues(parseAbout({ highlights: [highlight({ lineEn: "L".repeat(121) })] }))).toEqual(["highlights.0.lineEn:too_long"]);
    expect(aboutIssues(parseAbout({ highlights: [highlight({ lineFa: "خ".repeat(121) })] }))).toEqual(["highlights.0.lineFa:too_long"]);
  });

  it("rejects a highlight missing any of its four texts, with an error on that field", () => {
    for (const field of ["titleFa", "titleEn", "lineFa", "lineEn"]) {
      expect(aboutIssues(parseAbout({ highlights: [highlight(), highlight({ [field]: "  " })] }))).toEqual([`highlights.1.${field}:required`]);
    }
    const partial = { titleFa: "ت", titleEn: "T", lineFa: "خ" };
    expect(aboutIssues(parseAbout({ highlights: [partial] }))).toEqual(["highlights.0.lineEn:required"]);
  });

  it("needs both alt texts, 1 to 150 characters, once an image is set", () => {
    const id = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
    expect(aboutIssues(parseAbout({ imageMediaObjectId: id, imageAltFa: "عکس" }))).toEqual(["imageAltEn:required"]);
    expect(aboutIssues(parseAbout({ imageMediaObjectId: id }))).toEqual(["imageAltFa:required", "imageAltEn:required"]);
    expect(parseAbout({ imageMediaObjectId: id, imageAltFa: "ع".repeat(150), imageAltEn: "A".repeat(150) }).success).toBe(true);
    expect(aboutIssues(parseAbout({ imageMediaObjectId: id, imageAltFa: "ع".repeat(151), imageAltEn: "A" }))).toEqual(["imageAltFa:too_long"]);
    expect(aboutIssues(parseAbout({ imageMediaObjectId: id, imageAltFa: "ع", imageAltEn: "A\nB" }))).toEqual(["imageAltEn:invalid"]);
    expect(aboutIssues(parseAbout({ imageMediaObjectId: "not-a-uuid", imageAltFa: "ع", imageAltEn: "A" }))).toEqual(["imageMediaObjectId:invalid"]);
  });

  it("treats the image as left alone when omitted and removed (alts cleared) when null", () => {
    const omitted = parseAbout();
    expect(omitted.success && omitted.data.imageMediaObjectId).toBeUndefined();
    const removed = parseAbout({ imageMediaObjectId: null, imageAltFa: "  ", imageAltEn: null });
    expect(removed.success && [removed.data.imageMediaObjectId, removed.data.imageAltFa, removed.data.imageAltEn]).toEqual([null, null, null]);
  });

  it("needs the version the admin loaded", () => {
    expect(aboutIssues(aboutSaveSchema.safeParse({ ...document }))).toContain("expectedUpdatedAt:required");
  });
});
