import { z } from "zod";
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
}

export interface ImportOverCapDetail {
  cap: ImportCapName;
  limit: number;
  actual: number;
}
