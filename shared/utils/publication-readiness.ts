import { isValidSlug } from "./slug";

/**
 * The publication requirements of a perfume (products spec, "Publication validation"), decided by
 * one pure function that the server enforces and the product form shows live. The server's result
 * is authoritative; the form never enforces anything this function does not.
 */
export const PUBLICATION_KEYS = ["names", "descriptions", "slug", "brand", "notes", "occasions", "attributes", "rows", "prices", "images"] as const;
export type PublicationKey = (typeof PUBLICATION_KEYS)[number];

type Text = string | null | undefined;

/** The parts of a product document the requirements look at; every field may be missing in a draft. */
export interface PublicationDraft {
  nameFa?: Text;
  nameEn?: Text;
  descriptionFa?: Text;
  descriptionEn?: Text;
  slug?: Text;
  brandId?: Text;
  noteIds?: readonly string[];
  occasionIds?: readonly string[];
  gender?: Text;
  temperature?: Text;
  detailRows?: readonly { labelFa?: Text; valueFa?: Text; labelEn?: Text; valueEn?: Text }[];
  /** Whole Toman by bottle-size id. */
  prices?: Readonly<Record<string, number>>;
  images?: readonly { mediaObjectId: string; altFa?: Text; altEn?: Text }[];
}

export interface PublicationContext {
  /** Ids of the globally enabled bottle sizes; every one of them needs a price. */
  enabledSizeIds: readonly string[];
}

export interface PublicationResult {
  /** All ten requirements, in the fixed order of `PUBLICATION_KEYS`. */
  requirements: { key: PublicationKey; met: boolean }[];
  /** The unmet keys, in the same order (the `missing` list of `422 publication_invalid`). */
  missing: PublicationKey[];
  ready: boolean;
  /** The fields behind each miss, by path (`nameFa`, `detailRows.0.labelFa`, `prices.<sizeId>`, `images.0.altEn`), with a message code. */
  fieldErrors: Record<string, string[]>;
}

const filled = (value: Text) => typeof value === "string" && value.trim().length > 0;
const validPrice = (price: unknown) => typeof price === "number" && Number.isInteger(price) && price > 0;

export function evaluatePublicationReadiness(draft: PublicationDraft, context: PublicationContext): PublicationResult {
  const fieldErrors: Record<string, string[]> = {};
  const fail = (path: string, code: "required" | "invalid") => {
    (fieldErrors[path] ??= []).push(code);
  };

  // Names and descriptions: both languages.
  const names = [filled(draft.nameFa), filled(draft.nameEn)];
  if (!names[0]) fail("nameFa", "required");
  if (!names[1]) fail("nameEn", "required");
  const descriptions = [filled(draft.descriptionFa), filled(draft.descriptionEn)];
  if (!descriptions[0]) fail("descriptionFa", "required");
  if (!descriptions[1]) fail("descriptionEn", "required");

  // Slug: present and in the allowed format (uniqueness is the database's and the service's check).
  const slugGiven = filled(draft.slug);
  const slugOk = slugGiven && isValidSlug(draft.slug!.trim());
  if (!slugGiven) fail("slug", "required");
  else if (!slugOk) fail("slug", "invalid");

  const brandOk = filled(draft.brandId);
  if (!brandOk) fail("brandId", "required");
  const notesOk = (draft.noteIds?.length ?? 0) > 0;
  if (!notesOk) fail("noteIds", "required");
  const occasionsOk = (draft.occasionIds?.length ?? 0) > 0;
  if (!occasionsOk) fail("occasionIds", "required");

  const genderOk = filled(draft.gender);
  const temperatureOk = filled(draft.temperature);
  if (!genderOk) fail("gender", "required");
  if (!temperatureOk) fail("temperature", "required");

  // Detail rows are optional, but a row that exists must be complete in both languages.
  let rowsOk = true;
  (draft.detailRows ?? []).forEach((row, index) => {
    for (const field of ["labelFa", "valueFa", "labelEn", "valueEn"] as const) {
      if (!filled(row[field])) {
        rowsOk = false;
        fail(`detailRows.${index}.${field}`, "required");
      }
    }
  });

  // Prices: a positive whole-Toman price for every enabled size. With no enabled size there is nothing
  // to sell, so the requirement cannot be met.
  let pricesOk = context.enabledSizeIds.length > 0;
  if (context.enabledSizeIds.length === 0) fail("prices", "required");
  for (const sizeId of context.enabledSizeIds) {
    const price = draft.prices?.[sizeId];
    if (price === undefined || price === null) {
      pricesOk = false;
      fail(`prices.${sizeId}`, "required");
    } else if (!validPrice(price)) {
      pricesOk = false;
      fail(`prices.${sizeId}`, "invalid");
    }
  }

  // Images: at least one, and every image has Persian and English alt text.
  const images = draft.images ?? [];
  let imagesOk = images.length > 0;
  if (images.length === 0) fail("images", "required");
  images.forEach((image, index) => {
    for (const field of ["altFa", "altEn"] as const) {
      if (!filled(image[field])) {
        imagesOk = false;
        fail(`images.${index}.${field}`, "required");
      }
    }
  });

  const met: Record<PublicationKey, boolean> = {
    names: names.every(Boolean),
    descriptions: descriptions.every(Boolean),
    slug: slugOk,
    brand: brandOk,
    notes: notesOk,
    occasions: occasionsOk,
    attributes: genderOk && temperatureOk,
    rows: rowsOk,
    prices: pricesOk,
    images: imagesOk,
  };
  const requirements = PUBLICATION_KEYS.map((key) => ({ key, met: met[key] }));
  const missing = requirements.filter((requirement) => !requirement.met).map((requirement) => requirement.key);
  return { requirements, missing, ready: missing.length === 0, fieldErrors };
}

/** The product page's sections (tabs): also the unit of permission for a save. */
export const PRODUCT_SECTIONS = ["basics", "classification", "details", "prices", "images"] as const;
export type ProductSection = (typeof PRODUCT_SECTIONS)[number];

/** Which section each publication requirement belongs to (to mark a tab that still needs work). */
export const PUBLICATION_SECTION: Record<PublicationKey, ProductSection> = {
  names: "basics",
  descriptions: "basics",
  slug: "basics",
  brand: "classification",
  notes: "classification",
  occasions: "classification",
  attributes: "classification",
  rows: "details",
  prices: "prices",
  images: "images",
};
