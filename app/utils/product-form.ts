import type { ImageFieldValue } from "~/components/admin/AdminImageField.vue";
import type { AdminProductDocument, ProductDocument } from "~~/shared/schemas/admin-products";
import type { PublicationDraft } from "~~/shared/utils/publication-readiness";
import { normalizeDigits } from "~~/shared/utils/phone";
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
  /** Whole Toman by bottle-size id, as typed (digits only); an empty field means no price for that size. */
  prices: Record<string, string>;
  images: ImageSlot[];
  /** The chosen primary image; empty means the first one. */
  primaryMediaObjectId: string | null;
}

/** One place in the image list: a picked or loaded image, or an empty slot waiting for a file. */
export interface ImageSlot {
  /** Client-only key, so slots can be reordered and removed without relying on their position. */
  key: string;
  value: ImageFieldValue | null;
}

let slotKey = 0;
export const newSlotKey = () => `slot-${(slotKey += 1)}`;

let rowKey = 0;
export const newRowKey = () => `row-${(rowKey += 1)}`;

export const slugForName = (nameEn: string) => slugFromName(nameEn);

export function emptyProductForm(): ProductForm {
  return { nameFa: "", nameEn: "", descriptionFa: "", descriptionEn: "", slug: "", slugTouched: false, brandId: null, noteIds: [], occasionIds: [], gender: "", temperature: "", detailRows: [], prices: {}, images: [], primaryMediaObjectId: null };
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
    prices: Object.fromEntries(Object.entries(document.prices).map(([sizeId, price]) => [sizeId, String(price)])),
    images: document.images.map((image) => ({
      key: newSlotKey(),
      value: { mediaObjectId: image.mediaObjectId, altFa: image.altFa ?? "", altEn: image.altEn ?? "", previewUrl: image.previewUrl, width: image.width, height: image.height },
    })),
    primaryMediaObjectId: document.primaryMediaObjectId,
  };
}

const orNull = (value: string) => value.trim() || null;

/** Keeps only the digits of what was typed (Persian and Arabic-Indic digits become ASCII, separators are dropped). */
export const cleanPriceInput = (value: string) => normalizeDigits(value).replace(/[^0-9]/g, "");
/** The digits of a price grouped in thousands for display (`2400000` -> `2,400,000`); the form keeps the plain digits. */
export const formatPriceInput = (value: string) => value.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
const isPrice = (value: string) => /^[0-9]+$/.test(value) && Number(value) > 0;
const priceBody = (prices: Record<string, string>) =>
  Object.fromEntries(Object.entries(prices).flatMap(([sizeId, value]) => (isPrice(value.trim()) ? [[sizeId, Number(value.trim())]] : [])));

const filledImages = (form: ProductForm) => form.images.flatMap((slot) => (slot.value ? [slot.value] : []));

/** The create/save body: blank text becomes null; empty image slots and empty prices are left out. */
export function formToBody(form: ProductForm) {
  const images = filledImages(form);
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
    prices: priceBody(form.prices),
    images: images.map((image) => ({ mediaObjectId: image.mediaObjectId, altFa: orNull(image.altFa), altEn: orNull(image.altEn) })),
    primaryMediaObjectId: images.some((image) => image.mediaObjectId === form.primaryMediaObjectId) ? form.primaryMediaObjectId : null,
  } satisfies ProductDocument;
}

/** What the publication-readiness function reads, from the form plus the loaded prices and images. */
export function toPublicationDraft(form: ProductForm): PublicationDraft {
  return formToBody(form);
}

/** A typed price must be a positive whole number of Toman; an empty field is fine (no price for that size). */
export function priceErrors(form: ProductForm): Record<string, string> {
  return Object.fromEntries(Object.entries(form.prices).flatMap(([sizeId, value]) => (value.trim() && !isPrice(value.trim()) ? [[`prices.${sizeId}`, "invalid"]] : [])));
}

export function isProductFormDirty(form: ProductForm, loaded: AdminProductDocument | undefined): boolean {
  const baseline = loaded ? formFromDocument(loaded) : emptyProductForm();
  const comparable = (value: ProductForm) => JSON.stringify({ ...value, slugTouched: undefined, detailRows: value.detailRows.map(({ id: _id, ...row }) => row), prices: Object.fromEntries(Object.entries(value.prices).filter(([, price]) => price.trim()).map(([id, price]) => [id, price.trim()])), images: filledImages(value).map((image) => [image.mediaObjectId, image.altFa.trim(), image.altEn.trim()]), primaryMediaObjectId: formToBody(value).primaryMediaObjectId ?? filledImages(value)[0]?.mediaObjectId ?? null, noteIds: [...value.noteIds].sort(), occasionIds: [...value.occasionIds].sort() });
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
