import { z } from "zod";
import { requiredOrInvalid } from "./issue-messages";
import { ownerImageShape, withOwnerImageRule, type OwnerImage } from "./owner-image";

/** Scent note and occasion create/update body (admin-taxonomy spec): Persian and English names, both required and trimmed. */
const name = () =>
  z.string(requiredOrInvalid).trim().min(1, "required").max(200, "too_long");
export const taxonomyInputSchema = z.object({ nameFa: name(), nameEn: name() });
export type TaxonomyInput = z.output<typeof taxonomyInputSchema>;

/** Scent notes also carry an optional image (see `owner-image`); occasions never do. */
export const scentNoteInputSchema = withOwnerImageRule(z.object({ nameFa: name(), nameEn: name(), ...ownerImageShape }));
export type ScentNoteInput = z.output<typeof scentNoteInputSchema>;

export const TAXONOMY_KINDS = ["scent-note", "occasion"] as const;
export type TaxonomyKind = (typeof TAXONOMY_KINDS)[number];

export interface AdminTaxonomyRow {
  id: string;
  nameFa: string;
  nameEn: string;
  /** Perfumes (any status) that reference the record; Delete is only possible at 0. */
  perfumeCount: number;
  updatedAt: string;
  /** Present for record types that carry an image (scent notes); null when this one has none. */
  image?: OwnerImage | null;
}

export interface AdminTaxonomyList {
  items: AdminTaxonomyRow[];
  total: number;
  page: number;
  pageSize: number;
}
