import { z } from "zod";

const optionalAlt = z
  .string({ invalid_type_error: "invalid" })
  .trim()
  .max(300, "too_long")
  .nullish()
  .transform((value) => (value === undefined ? undefined : value ? value : null));

/**
 * Brand create/update body (admin-taxonomy spec): English name required, Persian alias optional, all
 * trimmed. The image is a staged upload's id with Persian and English alt text (both required once
 * an image is set); an omitted `imageMediaObjectId` leaves the image unchanged and `null` removes it.
 */
export const brandInputSchema = z
  .object({
    nameEn: z.string({ required_error: "required", invalid_type_error: "invalid" }).trim().min(1, "required").max(200, "too_long"),
    nameFa: z
      .string({ invalid_type_error: "invalid" })
      .trim()
      .max(200, "too_long")
      .nullish()
      .transform((value) => (value ? value : null)),
    imageMediaObjectId: z.string().uuid("invalid").nullish(),
    imageAltFa: optionalAlt,
    imageAltEn: optionalAlt,
  })
  .superRefine((input, ctx) => {
    if (!input.imageMediaObjectId) return;
    if (!input.imageAltFa) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["imageAltFa"], message: "required" });
    if (!input.imageAltEn) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["imageAltEn"], message: "required" });
  });
export type BrandInput = z.output<typeof brandInputSchema>;

export interface BrandImage {
  mediaObjectId: string;
  url: string;
  width: number;
  height: number;
  altFa: string;
  altEn: string;
}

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
