import {
  ABOUT_ALT_MAX,
  ABOUT_BODY_MAX,
  ABOUT_EXCERPT_MAX,
  ABOUT_EXCERPT_MIN,
  ABOUT_HIGHLIGHT_LINE_MAX,
  ABOUT_HIGHLIGHT_TITLE_MAX,
  ABOUT_HIGHLIGHTS_MAX,
  type AdminAbout,
} from "../schemas/admin-shop-content";

// The About tab's form model (.specs/admin-shop-content/spec.md "About tab"): plain strings the inputs bind to,
// the signature that decides whether Save is enabled, the request body, and the mapping from a Zod or server
// error code to the message the admin reads. The page validates with the same `aboutSaveSchema` the API uses.

/** A highlight as typed; `key` is a client-only identity so reordering keeps each row's focus and value. */
export interface HighlightDraft {
  key: number;
  titleFa: string;
  titleEn: string;
  lineFa: string;
  lineEn: string;
}

/** The hero as the form holds it: the staged or current media id, its alts and the preview address. */
export interface HeroDraft {
  mediaObjectId: string;
  altFa: string;
  altEn: string;
  previewUrl: string;
}

export interface AboutForm {
  excerptFa: string;
  excerptEn: string;
  bodyHtmlFa: string;
  bodyHtmlEn: string;
  highlights: HighlightDraft[];
  hero: HeroDraft | null;
}

let nextKey = 0;
export const emptyHighlight = (): HighlightDraft => ({ key: ++nextKey, titleFa: "", titleEn: "", lineFa: "", lineEn: "" });

export function formFromAbout(about: AdminAbout): AboutForm {
  return {
    excerptFa: about.excerptFa,
    excerptEn: about.excerptEn,
    bodyHtmlFa: about.bodyHtmlFa,
    bodyHtmlEn: about.bodyHtmlEn,
    highlights: about.highlights.map((row) => ({ key: ++nextKey, ...row })),
    hero: about.image ? { mediaObjectId: about.image.mediaObjectId, altFa: about.image.altFa, altEn: about.image.altEn, previewUrl: about.image.url } : null,
  };
}

/** The request body for `PUT about`: no hero sends `null` (nothing to remove when there was none), a hero sends its id and both alts. */
export function aboutBodyFromForm(form: AboutForm, expectedUpdatedAt: string) {
  return {
    excerptFa: form.excerptFa,
    excerptEn: form.excerptEn,
    bodyHtmlFa: form.bodyHtmlFa,
    bodyHtmlEn: form.bodyHtmlEn,
    highlights: form.highlights.map(({ titleFa, titleEn, lineFa, lineEn }) => ({ titleFa, titleEn, lineFa, lineEn })),
    imageMediaObjectId: form.hero?.mediaObjectId ?? null,
    imageAltFa: form.hero?.altFa ?? null,
    imageAltEn: form.hero?.altEn ?? null,
    expectedUpdatedAt,
  };
}

/** Equal while nothing the admin typed differs from what was loaded (row keys and the preview address do not count). */
export function aboutFormSignature(form: AboutForm): string {
  return JSON.stringify({
    ...form,
    highlights: form.highlights.map(({ titleFa, titleEn, lineFa, lineEn }) => [titleFa, titleEn, lineFa, lineEn]),
    hero: form.hero && [form.hero.mediaObjectId, form.hero.altFa, form.hero.altEn],
  });
}

/** The characters that count toward the excerpt limit: trimmed, as the schema counts them. */
export const excerptLength = (value: string) => value.replace(/\r\n?/g, "\n").trim().length;

const LIMITS: Record<string, { max?: number; min?: number }> = {
  excerptFa: { min: ABOUT_EXCERPT_MIN, max: ABOUT_EXCERPT_MAX },
  excerptEn: { min: ABOUT_EXCERPT_MIN, max: ABOUT_EXCERPT_MAX },
  bodyHtmlFa: { max: ABOUT_BODY_MAX },
  bodyHtmlEn: { max: ABOUT_BODY_MAX },
  titleFa: { max: ABOUT_HIGHLIGHT_TITLE_MAX },
  titleEn: { max: ABOUT_HIGHLIGHT_TITLE_MAX },
  lineFa: { max: ABOUT_HIGHLIGHT_LINE_MAX },
  lineEn: { max: ABOUT_HIGHLIGHT_LINE_MAX },
  imageAltFa: { max: ABOUT_ALT_MAX },
  imageAltEn: { max: ABOUT_ALT_MAX },
  highlights: { max: ABOUT_HIGHLIGHTS_MAX },
};

/** The i18n key (under `admin.shopContent.errors`) and its values for one error code on one field path. */
export function aboutErrorMessageOf(path: string, code: string): { key: string; values: Record<string, number> } {
  const field = path.split(".").pop() ?? path;
  const values = { ...LIMITS[field] };
  switch (code) {
    case "required":
      return { key: "required", values };
    case "too_long":
      return { key: "tooLong", values };
    case "too_short":
      return { key: "tooShort", values };
    case "too_many":
      return { key: "tooManyHighlights", values };
    case "invalid":
      return { key: "invalid.text", values };
    case "unsupported_content":
      return { key: "unsupportedContent", values };
    default:
      return { key: "unknown", values };
  }
}

/** The DOM id of the control behind an error path (`about-highlights-0-titleFa`). */
export const aboutFieldId = (path: string) => `about-${path.replace(/\./g, "-")}`;

/** The form path of a hero error: the alt controls live inside the image field, under these names. */
export const HERO_ALT_PATHS = { altFa: "imageAltFa", altEn: "imageAltEn" } as const;
