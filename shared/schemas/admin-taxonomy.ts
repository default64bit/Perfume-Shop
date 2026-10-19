import { z } from "zod";

/** Scent note and occasion create/update body (admin-taxonomy spec): Persian and English names, both required and trimmed. */
const name = () =>
  z.string({ required_error: "required", invalid_type_error: "invalid" }).trim().min(1, "required").max(200, "too_long");
export const taxonomyInputSchema = z.object({ nameFa: name(), nameEn: name() });
export type TaxonomyInput = z.output<typeof taxonomyInputSchema>;

export const TAXONOMY_KINDS = ["scent-note", "occasion"] as const;
export type TaxonomyKind = (typeof TAXONOMY_KINDS)[number];

export interface AdminTaxonomyRow {
  id: string;
  nameFa: string;
  nameEn: string;
  /** Perfumes (any status) that reference the record; Delete is only possible at 0. */
  perfumeCount: number;
  updatedAt: string;
}

export interface AdminTaxonomyList {
  items: AdminTaxonomyRow[];
  total: number;
  page: number;
  pageSize: number;
}
