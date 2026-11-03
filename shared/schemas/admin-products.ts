import { z } from "zod";
import { PERFUME_AVAILABILITIES, PERFUME_GENDERS, PERFUME_STATUSES, PERFUME_TEMPERATURES } from "../constants/database-enums";
import { isValidSlug } from "../utils/slug";
import { adminListQuerySchema } from "./admin-list";

// Shared by the product API (Zod at the boundary) and the product form (admin-products spec).

const uuid = z.string().uuid("invalid");
const blankToNull = (value: string | null | undefined) => (value === undefined ? undefined : value ? value : null);
const optionalText = (max: number) =>
  z.string({ invalid_type_error: "invalid" }).trim().max(max, "too_long").nullish().transform(blankToNull);
const requiredText = (max: number) => z.string({ required_error: "required", invalid_type_error: "invalid" }).trim().min(1, "required").max(max, "too_long");
const enumOrNull = <T extends readonly [string, ...string[]]>(values: T) => z.enum(values, { errorMap: () => ({ message: "invalid" }) }).nullish();

export const MAX_PRODUCT_IMAGES = 10;
export const MAX_DETAIL_ROWS = 30;
/** Notes and occasions per perfume, the same cap as the catalog import. */
export const MAX_TAXONOMY_LINKS = 100;

const detailRowSchema = z.object({
  labelFa: requiredText(200),
  valueFa: requiredText(500),
  labelEn: requiredText(200),
  valueEn: requiredText(500),
});

const imageSchema = z.object({ mediaObjectId: uuid, altFa: optionalText(300), altEn: optionalText(300) });

/** The editable fields of a perfume. A draft may omit any of them; what is sent must be valid. */
const documentShape = {
  nameFa: optionalText(200),
  nameEn: optionalText(200),
  descriptionFa: optionalText(5000),
  descriptionEn: optionalText(5000),
  // Format is checked per field, so a bad slug is reported together with every other field error.
  slug: optionalText(120).refine((slug) => !slug || isValidSlug(slug), "invalid"),
  brandId: uuid.nullish(),
  noteIds: z.array(uuid).max(MAX_TAXONOMY_LINKS, "too_many").default([]),
  occasionIds: z.array(uuid).max(MAX_TAXONOMY_LINKS, "too_many").default([]),
  gender: enumOrNull(PERFUME_GENDERS),
  temperature: enumOrNull(PERFUME_TEMPERATURES),
  detailRows: z.array(detailRowSchema).max(MAX_DETAIL_ROWS, "too_many").default([]),
  /** Whole Toman by bottle-size id. */
  prices: z.record(uuid, z.number({ invalid_type_error: "invalid" }).int("invalid").positive("invalid")).default({}),
  images: z.array(imageSchema).max(MAX_PRODUCT_IMAGES, "too_many").default([]),
  primaryMediaObjectId: uuid.nullish(),
};

type DocumentFields = { noteIds: string[]; occasionIds: string[]; images: { mediaObjectId: string }[]; primaryMediaObjectId?: string | null };

/** Rules that look across fields: no repeated ids, and the primary image being one of the images. */
// Generic over the parsed output (not the schema type) so the full output type survives `superRefine`.
function withDocumentRules<Out extends DocumentFields, In>(schema: z.ZodType<Out, z.ZodTypeDef, In>) {
  return schema.superRefine((document, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
    if (new Set(document.noteIds).size !== document.noteIds.length) issue("noteIds", "duplicate");
    if (new Set(document.occasionIds).size !== document.occasionIds.length) issue("occasionIds", "duplicate");
    const imageIds = document.images.map((image) => image.mediaObjectId);
    if (new Set(imageIds).size !== imageIds.length) issue("images", "duplicate");
    if (document.primaryMediaObjectId && !imageIds.includes(document.primaryMediaObjectId)) issue("primaryMediaObjectId", "not_an_image");
  });
}

const documentObject = z.object(documentShape);
const version = z.string({ required_error: "required" }).datetime({ offset: true, message: "invalid" });

/** Create body, and the document part of a save. */
export const productDocumentSchema = withDocumentRules(documentObject);
/** `PUT`: the whole document plus the version it was loaded at (`409 stale_version` when it moved on). */
export const productSaveSchema = withDocumentRules(documentObject.extend({ expectedUpdatedAt: version }));
/** `POST …/publish | archive | restore`. */
export const productStateBodySchema = z.object({ expectedUpdatedAt: version });
/** `POST …/availability`. */
export const productAvailabilityBodySchema = z.object({ available: z.boolean({ required_error: "required", invalid_type_error: "invalid" }), expectedUpdatedAt: version });

/** `GET` list: the shared `q` and `page`, plus one value per filter (`brand=none` selects perfumes without a brand). */
export const productListQuerySchema = adminListQuerySchema.extend({
  status: z.enum(PERFUME_STATUSES).optional(),
  availability: z.enum(PERFUME_AVAILABILITIES).optional(),
  brand: z.union([z.literal("none"), uuid]).optional(),
  gender: z.enum(PERFUME_GENDERS).optional(),
  temperature: z.enum(PERFUME_TEMPERATURES).optional(),
});

export type ProductDocument = z.output<typeof productDocumentSchema>;
export type ProductSaveBody = z.output<typeof productSaveSchema>;
export type ProductStateBody = z.output<typeof productStateBodySchema>;
export type ProductAvailabilityBody = z.output<typeof productAvailabilityBodySchema>;
export type ProductListQuery = z.output<typeof productListQuerySchema>;

/** One row of the admin Products list. */
export interface AdminProductRow {
  id: string;
  slug: string | null;
  name: { fa: string | null; en: string | null };
  brand: { id: string; nameEn: string; nameFa: string | null } | null;
  /** The primary image (or the first one): a public URL, or the admin preview URL while the object is still private. */
  primaryImage: { url: string; width: number; height: number; altFa: string | null; altEn: string | null } | null;
  status: (typeof PERFUME_STATUSES)[number];
  availability: (typeof PERFUME_AVAILABILITIES)[number];
  gender: (typeof PERFUME_GENDERS)[number] | null;
  updatedAt: string;
}

export interface AdminProductList {
  items: AdminProductRow[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ProductReference {
  id: string;
  nameEn: string;
  nameFa: string | null;
}

/** The whole editable perfume as `GET /api/v1/admin/products/:id` returns it (admin-products spec). */
export interface AdminProductDocument {
  id: string;
  nameFa: string | null;
  nameEn: string | null;
  descriptionFa: string | null;
  descriptionEn: string | null;
  slug: string | null;
  brandId: string | null;
  noteIds: string[];
  occasionIds: string[];
  gender: (typeof PERFUME_GENDERS)[number] | null;
  temperature: (typeof PERFUME_TEMPERATURES)[number] | null;
  detailRows: { labelFa: string; valueFa: string; labelEn: string; valueEn: string }[];
  /** Whole Toman by bottle-size id. */
  prices: Record<string, number>;
  images: { mediaObjectId: string; altFa: string | null; altEn: string | null; previewUrl: string; width: number; height: number }[];
  primaryMediaObjectId: string | null;
  status: (typeof PERFUME_STATUSES)[number];
  availability: (typeof PERFUME_AVAILABILITIES)[number];
  /** The version: send it back as `expectedUpdatedAt` on a save. */
  updatedAt: string;
  /** The selected records with their labels, so a picker can show them without another request. */
  brand: ProductReference | null;
  notes: ProductReference[];
  occasions: ProductReference[];
  /** The globally enabled bottle sizes (each needs a price to publish). */
  enabledSizes: { id: string; sizeMl: number }[];
  /** The server's verdict on the publication requirements; authoritative. */
  readiness: { requirements: { key: string; met: boolean }[]; missing: string[]; ready: boolean; fieldErrors: Record<string, string[]> };
  /** The sections the requesting admin may change. */
  editableSections: ("basics" | "classification" | "details" | "prices" | "images")[];
}
