import { z } from "zod";

// The image part shared by every record that can carry one (brands, scent notes): a staged upload's
// id with Persian and English alt text. Omitting `imageMediaObjectId` leaves the image unchanged and
// `null` removes it; once an image is set both alt texts are required.

const optionalAlt = z
  .string({ invalid_type_error: "invalid" })
  .trim()
  .max(300, "too_long")
  .nullish()
  .transform((value) => (value === undefined ? undefined : value ? value : null));

export const ownerImageShape = {
  imageMediaObjectId: z.string().uuid("invalid").nullish(),
  imageAltFa: optionalAlt,
  imageAltEn: optionalAlt,
};

type WithImage = { imageMediaObjectId?: string | null; imageAltFa?: string | null; imageAltEn?: string | null };

/** Adds the rule "both alt texts are required once an image is set" to a schema that includes `ownerImageShape`. */
export function withOwnerImageRule<T extends z.ZodType<WithImage, z.ZodTypeDef, unknown>>(schema: T) {
  return schema.superRefine((input, ctx) => {
    if (!input.imageMediaObjectId) return;
    if (!input.imageAltFa) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["imageAltFa"], message: "required" });
    if (!input.imageAltEn) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["imageAltEn"], message: "required" });
  });
}

/** An attached image as the admin API returns it (the public URL, never a storage key). */
export interface OwnerImage {
  mediaObjectId: string;
  url: string;
  width: number;
  height: number;
  altFa: string;
  altEn: string;
}
