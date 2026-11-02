import { z } from "zod";
import { PERFUME_GENDERS, PERFUME_TEMPERATURES } from "../constants/database-enums";
import type { PublicationKey } from "../utils/publication-readiness";
import { isValidSlug } from "../utils/slug";
import type { ImportCapName, ImportReasonCode } from "../constants/catalog-import";

// Catalog import (admin-catalog-import spec): the entry schemas reuse the existing field limits (names 200, alt texts
// 300) and are strict, so an unknown key is seen. Values are trimmed; a blank value is "not supplied".

/** A reason is a machine code with a JSON path and parameters, never text: the page words it in the admin's language. */
export interface ImportReason {
  code: ImportReasonCode;
  /** JSON path in the uploaded document, e.g. `brands[2].nameFa`; empty for a file-level notice. */
  path: string;
  params: Record<string, string | number | string[]>;
}

const optionalText = (max: number) => z.string({ invalid_type_error: "invalid" }).trim().max(max, "too_long").optional();
const requiredName = z.string({ required_error: "required", invalid_type_error: "invalid" }).trim().min(1, "required").max(200, "too_long");

export const importImageSchema = z
  .object({ file: optionalText(500), altEn: optionalText(300), altFa: optionalText(300) })
  .strict();

/** A brand description: only the English name is required; the Persian name and image are optional. */
export const importBrandEntrySchema = z.object({ nameEn: requiredName, nameFa: optionalText(200), image: importImageSchema.optional() }).strict();
/** A scent note description (the Persian name is required later, after combining repeats). */
export const importScentNoteEntrySchema = importBrandEntrySchema;
/** An occasion description; it never carries an image, so image fields are accepted only to be ignored with a warning. */
export const importOccasionEntrySchema = importBrandEntrySchema;

const perfumeText = (max: number) => z.string({ invalid_type_error: "invalid" }).trim().max(max, "too_long").optional();
const enumValue = <T extends readonly [string, ...string[]]>(values: T) => z.enum(values, { errorMap: () => ({ message: "invalid" }) }).optional();
/** A mention of a brand, note or occasion: its English name, as a string (there is no inline description form). */
const mention = z.string({ required_error: "required", invalid_type_error: "invalid" }).trim().min(1, "required").max(200, "too_long");

const importPerfumeImageSchema = z
  .object({
    file: z.string({ required_error: "required", invalid_type_error: "invalid" }).trim().min(1, "required").max(500, "too_long"),
    altEn: perfumeText(300),
    altFa: perfumeText(300),
    primary: z.boolean({ invalid_type_error: "invalid" }).optional(),
  })
  .strict();

const importDetailRowSchema = z.object({ labelEn: perfumeText(200), labelFa: perfumeText(200), valueEn: perfumeText(500), valueFa: perfumeText(500) }).strict();

/** A perfume of the file. Every field is optional (an omitted one is incompleteness); what is sent must be valid. */
export const importPerfumeEntrySchema = z
  .object({
    slug: perfumeText(120).refine((slug) => !slug || isValidSlug(slug), "invalid"),
    nameEn: perfumeText(200),
    nameFa: perfumeText(200),
    descriptionEn: perfumeText(5000),
    descriptionFa: perfumeText(5000),
    brand: perfumeText(200),
    notes: z.array(mention).max(100, "too_many").optional(),
    occasions: z.array(mention).max(100, "too_many").optional(),
    gender: enumValue(PERFUME_GENDERS),
    temperature: enumValue(PERFUME_TEMPERATURES),
    prices: z.record(z.string(), z.number({ invalid_type_error: "invalid" }).int("invalid").positive("invalid").safe("invalid")).optional(),
    detailRows: z.array(importDetailRowSchema).max(30, "too_many").optional(),
    images: z.array(importPerfumeImageSchema).max(10, "too_many").optional(),
  })
  .strict();

export type ImportPerfumeEntry = z.output<typeof importPerfumeEntrySchema>;

export type ImportTaxonomyEntry = z.output<typeof importBrandEntrySchema>;

export type ImportTaxonomyKind = "brand" | "scent-note" | "occasion";

export interface ImportTaxonomyRecord {
  kind: ImportTaxonomyKind;
  /** JSON path of the entry (the first one, when repeats were combined). */
  path: string;
  /** The English name as the file wrote it (trimmed); null for an entry that had none. */
  nameEn: string | null;
  nameFa: string | null;
  outcome: "create" | "reuse" | "left_out";
  /** The image that will be stored with the record, or null. */
  image: { file: string; altEn: string; altFa: string } | null;
  /** What decided the outcome (`name_exists` for a reuse; the left-out causes). */
  reasons: ImportReason[];
  warnings: ImportReason[];
}

export type ImportPerfumeOutcome = "published" | "draft" | "skipped" | "left_out";

/** One of the ten publication requirements with, for a miss, the fields behind it (prices: the missing sizes in ml). */
export interface ImportRequirement {
  key: PublicationKey;
  met: boolean;
  params: { fields?: string[]; missing?: number[] };
}

export interface ImportMentionRef {
  name: string;
  /** Will be created by this import (described in the file, or a brand mentioned only by name). */
  isNew: boolean;
}

export interface ImportPerfumeRecord {
  path: string;
  outcome: ImportPerfumeOutcome;
  nameEn: string | null;
  nameFa: string | null;
  slug: string | null;
  slugDerived: boolean;
  brand: ImportMentionRef | null;
  notes: ImportMentionRef[];
  occasions: ImportMentionRef[];
  gender: string | null;
  temperature: string | null;
  /** Whole Toman by bottle size in ml, enabled sizes only. */
  prices: Record<string, number>;
  lowestPrice: number | null;
  /** The image paths in the file, the primary one marked. */
  images: { file: string; primary: boolean }[];
  detailRowCount: number;
  /** The ten requirements; empty for a skipped or left-out perfume. */
  requirements: ImportRequirement[];
  reasons: ImportReason[];
  warnings: ImportReason[];
}

export interface ImportKindCounts {
  created: number;
  reused: number;
  leftOut: number;
}

export interface ImportPreview {
  /** SHA-256 over the `catalog` part and the digests of the image parts; the commit recomputes it. */
  fingerprint: string;
  counts: {
    perfumes: { published: number; draft: number; skipped: number; leftOut: number };
    brands: ImportKindCounts;
    scentNotes: ImportKindCounts;
    occasions: ImportKindCounts;
  };
  /** "Create N records": every new record; reused ones are not counted. */
  toCreate: { total: number; perfumes: number; brands: number; scentNotes: number; occasions: number };
  notices: ImportReason[];
  brands: ImportTaxonomyRecord[];
  scentNotes: ImportTaxonomyRecord[];
  occasions: ImportTaxonomyRecord[];
  perfumes: ImportPerfumeRecord[];
}

export type ImportEntryKind = ImportTaxonomyKind | "perfume";
export type ImportResultOutcome = "created" | "reused" | "skipped" | "left_out" | "failed" | "not_attempted";

/** One record of the results: what the commit did with it. */
export interface ImportResultEntry {
  kind: ImportEntryKind;
  path: string;
  nameEn: string | null;
  outcome: ImportResultOutcome;
  /** The created record's id, for the page's Open link. */
  id?: string;
  /** A created perfume's status. */
  status?: "published" | "draft";
  /** Why a record failed or was not attempted, or was left out/skipped (a code and path, never text). */
  reason?: ImportReason;
}

export interface ImportResultCounts {
  created: number;
  reused: number;
  skipped: number;
  leftOut: number;
  failed: number;
  notAttempted: number;
}

/** What a commit did (spec "Results payload"): counts per kind, one entry per record and the request id that matches the log. */
export interface ImportResults {
  requestId: string;
  totals: ImportResultCounts;
  counts: {
    perfumes: ImportResultCounts & { published: number; draft: number };
    brands: ImportResultCounts;
    scentNotes: ImportResultCounts;
    occasions: ImportResultCounts;
  };
  entries: ImportResultEntry[];
}

export interface ImportOverCapDetail {
  cap: ImportCapName;
  limit: number;
  actual: number;
}
