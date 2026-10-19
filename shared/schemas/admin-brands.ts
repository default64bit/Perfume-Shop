import { z } from "zod";

/** Brand create/update body (admin-taxonomy spec): English name required, Persian alias optional, all trimmed. */
export const brandInputSchema = z.object({
  nameEn: z.string({ required_error: "required", invalid_type_error: "invalid" }).trim().min(1, "required").max(200, "too_long"),
  nameFa: z
    .string({ invalid_type_error: "invalid" })
    .trim()
    .max(200, "too_long")
    .nullish()
    .transform((value) => (value ? value : null)),
});
export type BrandInput = z.output<typeof brandInputSchema>;

export interface AdminBrandRow {
  id: string;
  nameEn: string;
  nameFa: string | null;
  /** Perfumes (any status) that reference the brand; Delete is only possible at 0. */
  perfumeCount: number;
  updatedAt: string;
}

export interface AdminBrandList {
  items: AdminBrandRow[];
  total: number;
  page: number;
  pageSize: number;
}
