import { z } from "zod";
import { requiredOrInvalid, typeError } from "./issue-messages";
import { ownerImageShape, withOwnerImageRule, type OwnerImage } from "./owner-image";

/**
 * Brand create/update body (admin-taxonomy spec): English name required, Persian alias optional, all
 * trimmed, plus the optional image (see `owner-image`).
 */
export const brandInputSchema = withOwnerImageRule(
  z.object({
    nameEn: z.string(requiredOrInvalid).trim().min(1, "required").max(200, "too_long"),
    nameFa: z
      .string(typeError({ invalid: "invalid" }))
      .trim()
      .max(200, "too_long")
      .nullish()
      .transform((value) => (value ? value : null)),
    ...ownerImageShape,
  }),
);
export type BrandInput = z.output<typeof brandInputSchema>;
/** What the admin client sends; the server works on the parsed `BrandInput`. */
export type BrandRequest = z.input<typeof brandInputSchema>;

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
