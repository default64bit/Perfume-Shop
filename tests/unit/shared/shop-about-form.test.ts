// @vitest-environment node
import { describe, expect, it } from "vitest";
import { aboutSaveSchema, type AdminAbout } from "~~/shared/schemas/admin-shop-content";
import { aboutBodyFromForm, emptyHighlight, aboutErrorMessageOf, excerptLength, formFromAbout, aboutFormSignature } from "~~/shared/utils/shop-about-form";

const about = (over: Partial<AdminAbout> = {}): AdminAbout => ({
  published: true,
  excerptFa: "خلاصهٔ فارسی که به اندازهٔ کافی بلند است",
  excerptEn: "An English excerpt that is long enough",
  bodyHtmlFa: "<p>متن</p>",
  bodyHtmlEn: "<p>Body</p>",
  highlights: [{ titleFa: "الف", titleEn: "A", lineFa: "خط", lineEn: "Line" }],
  image: null,
  updatedAt: "2026-10-01T10:00:00.000Z",
  updatedByName: null,
  ...over,
});

describe("About form model", () => {
  it("is not dirty right after loading and ignores row keys and the preview address", () => {
    const loaded = about({ image: { mediaObjectId: "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b", url: "https://m/x.webp", width: 1, height: 1, altFa: "الف", altEn: "a" } });
    expect(aboutFormSignature(formFromAbout(loaded))).toBe(aboutFormSignature(formFromAbout(loaded)));
  });

  it("changes the signature for every edit, reorder and hero change", () => {
    const base = formFromAbout(about({ highlights: [{ titleFa: "1", titleEn: "1", lineFa: "1", lineEn: "1" }, { titleFa: "2", titleEn: "2", lineFa: "2", lineEn: "2" }] }));
    const signature = aboutFormSignature(base);
    const edited = formFromAbout(about());
    edited.excerptEn += "!";
    expect(aboutFormSignature(edited)).not.toBe(aboutFormSignature(formFromAbout(about())));
    const reordered = { ...base, highlights: [...base.highlights].reverse() };
    expect(aboutFormSignature(reordered)).not.toBe(signature);
    expect(aboutFormSignature({ ...base, hero: { mediaObjectId: "x", altFa: "", altEn: "", previewUrl: "" } })).not.toBe(signature);
  });

  it("builds a body the shared schema accepts, with the hero as an id and both alts, or null when there is none", () => {
    const withHero = formFromAbout(about({ image: { mediaObjectId: "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b", url: "u", width: 1, height: 1, altFa: "الف", altEn: "a" } }));
    expect(aboutSaveSchema.safeParse(aboutBodyFromForm(withHero, "2026-10-01T10:00:00.000Z")).success).toBe(true);
    const none = aboutBodyFromForm(formFromAbout(about()), "2026-10-01T10:00:00.000Z");
    expect(none.imageMediaObjectId).toBeNull();
    expect(aboutSaveSchema.safeParse(none).success).toBe(true);
  });

  it("reports a missing alt text, an incomplete highlight and an empty body through the shared schema", () => {
    const form = formFromAbout(about());
    form.hero = { mediaObjectId: "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b", altFa: "الف", altEn: "", previewUrl: "" };
    form.highlights.push(emptyHighlight());
    form.bodyHtmlEn = "";
    const result = aboutSaveSchema.safeParse(aboutBodyFromForm(form, "2026-10-01T10:00:00.000Z"));
    expect(result.success).toBe(false);
    const paths = result.success ? [] : result.error.issues.map((issue) => issue.path.join("."));
    expect(paths).toEqual(expect.arrayContaining(["imageAltEn", "bodyHtmlEn", "highlights.1.titleFa", "highlights.1.lineEn"]));
  });

  it("counts the excerpt the way the schema does", () => {
    expect(excerptLength("  abc \r\n ")).toBe(3);
  });

  it("maps codes to messages with the field's limits", () => {
    expect(aboutErrorMessageOf("excerptFa", "too_short")).toEqual({ key: "tooShort", values: { min: 20, max: 400 } });
    expect(aboutErrorMessageOf("highlights.0.titleEn", "too_long")).toEqual({ key: "tooLong", values: { max: 40 } });
    expect(aboutErrorMessageOf("highlights", "too_many").key).toBe("tooManyHighlights");
    expect(aboutErrorMessageOf("imageAltFa", "required").key).toBe("required");
  });
});
