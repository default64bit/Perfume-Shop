import { z } from "zod";
import { ownerImageShape, withOwnerImageRule, type OwnerImage } from "./owner-image";

/**
 * Brand create/update body (admin-taxonomy spec): English name required, Persian alias optional, all
 * trimmed, plus the optional image (see `owner-image`).
 */
export const brandInputSchema = withOwnerImageRule(
  z.object({
    nameEn: z.string({ required_error: "required", invalid_type_error: "invalid" }).trim().min(1, "required").max(200, "too_long"),
    nameFa: z
      .string({ invalid_type_error: "invalid" })
      .trim()
      .max(200, "too_long")
      .nullish()
      .transform((value) => (value ? value : null)),
    ...ownerImageShape,
  }),
);
export type BrandInput = z.output<typeof brandInputSchema>;

export type BrandImage = OwnerImage;

export interface AdminBrandRow {
  id: string;
  nameEn: string;
  nameFa: string | null;
  /** Perfumes (any status) that reference the brand; Delete is only possible at 0. */
  perfumeCount: number;
  updatedAt: string;
  image: BrandImage | null;
}

export interface AdminBrandList {
  items: AdminBrandRow[];
  total: number;
  page: number;
  pageSize: number;
}
