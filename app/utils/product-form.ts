import type { AdminProductDocument, ProductDocument } from "~~/shared/schemas/admin-products";
import type { PublicationDraft } from "~~/shared/utils/publication-readiness";
import { slugFromName } from "~~/shared/utils/slug";

// The product page's form state and its conversions (admin-products spec). Pure, so it is tested
// without a browser; the page component owns reactivity and the API calls.

export type Gender = "women" | "men" | "both";
export type Temperature = "cold" | "warm";

export interface DetailRowForm {
  /** Client-only key, so rows can be reordered and removed without relying on their position. */
  id: string;
  labelFa: string;
  valueFa: string;
  labelEn: string;
  valueEn: string;
}

export interface ProductForm {
  nameFa: string;
  nameEn: string;
  descriptionFa: string;
  descriptionEn: string;
  slug: string;
  /** True once the admin edited the slug (or the perfume already has one): it is then never regenerated from the name. */
  slugTouched: boolean;
  brandId: string | null;
  noteIds: string[];
  occasionIds: string[];
  gender: Gender | "";
  temperature: Temperature | "";
  detailRows: DetailRowForm[];
}

/** The parts of a loaded document the form does not edit here; they go back unchanged on a save. */
export type Passthrough = Pick<AdminProductDocument, "prices" | "images" | "primaryMediaObjectId">;

let rowKey = 0;
export const newRowKey = () => `row-${(rowKey += 1)}`;

export const slugForName = (nameEn: string) => slugFromName(nameEn);

export function emptyProductForm(): ProductForm {
  return { nameFa: "", nameEn: "", descriptionFa: "", descriptionEn: "", slug: "", slugTouched: false, brandId: null, noteIds: [], occasionIds: [], gender: "", temperature: "", detailRows: [] };
}

export function formFromDocument(document: AdminProductDocument): ProductForm {
  return {
    nameFa: document.nameFa ?? "",
    nameEn: document.nameEn ?? "",
    descriptionFa: document.descriptionFa ?? "",
    descriptionEn: document.descriptionEn ?? "",
    slug: document.slug ?? "",
    slugTouched: Boolean(document.slug),
    brandId: document.brandId,
    noteIds: [...document.noteIds],
    occasionIds: [...document.occasionIds],
    gender: document.gender ?? "",
    temperature: document.temperature ?? "",
    detailRows: document.detailRows.map((row) => ({ id: newRowKey(), ...row })),
  };
}

const orNull = (value: string) => value.trim() || null;

/** The create/save body: blank text becomes null, and prices and images travel back as loaded. */
export function formToBody(form: ProductForm, loaded: Passthrough | undefined) {
  return {
    nameFa: orNull(form.nameFa),
    nameEn: orNull(form.nameEn),
    descriptionFa: orNull(form.descriptionFa),
    descriptionEn: orNull(form.descriptionEn),
    slug: orNull(form.slug),
    brandId: form.brandId,
    noteIds: form.noteIds,
    occasionIds: form.occasionIds,
    gender: form.gender || null,
    temperature: form.temperature || null,
    detailRows: form.detailRows.map(({ labelFa, valueFa, labelEn, valueEn }) => ({ labelFa, valueFa, labelEn, valueEn })),
    prices: loaded?.prices ?? {},
    images: (loaded?.images ?? []).map((image) => ({ mediaObjectId: image.mediaObjectId, altFa: image.altFa, altEn: image.altEn })),
    primaryMediaObjectId: loaded?.primaryMediaObjectId ?? null,
  } satisfies ProductDocument;
}

/** What the publication-readiness function reads, from the form plus the loaded prices and images. */
export function toPublicationDraft(form: ProductForm, loaded: Passthrough | undefined): PublicationDraft {
  const body = formToBody(form, loaded);
  return { ...body, images: body.images };
}

export function isProductFormDirty(form: ProductForm, loaded: AdminProductDocument | undefined): boolean {
  const baseline = loaded ? formFromDocument(loaded) : emptyProductForm();
  const comparable = (value: ProductForm) => JSON.stringify({ ...value, slugTouched: undefined, detailRows: value.detailRows.map(({ id: _id, ...row }) => row), noteIds: [...value.noteIds].sort(), occasionIds: [...value.occasionIds].sort() });
  return comparable(form) !== comparable(baseline);
}

/** A detail row that exists must be complete in both languages (the server enforces this for drafts too). */
export function detailRowErrors(form: ProductForm): Record<string, string> {
  const errors: Record<string, string> = {};
  form.detailRows.forEach((row, index) => {
    for (const field of ["labelFa", "valueFa", "labelEn", "valueEn"] as const) {
      if (!row[field].trim()) errors[`detailRows.${index}.${field}`] = "required";
    }
  });
  return errors;
}

/** One message code per form field from the API's `fieldErrors` (the first code wins). */
export function mapServerFieldErrors(fieldErrors: Record<string, string[]>): Record<string, string> {
  return Object.fromEntries(Object.entries(fieldErrors).flatMap(([field, codes]) => (codes[0] ? [[field, codes[0]]] : [])));
}

const MESSAGE_KEYS: Record<string, string> = { required: "required", too_long: "tooLong", invalid: "invalid", slug_taken: "slugTaken", not_found: "notFound", duplicate: "duplicate" };
/** The translation key (under `admin.products.form.errors`) for a message code from the client checks or the API. */
export const errorMessageKey = (code: string) => MESSAGE_KEYS[code] ?? "invalid";
