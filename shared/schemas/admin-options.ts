import { z } from "zod";

export const ADMIN_OPTIONS_MAX = 50;

/** Query of the read-only picker/filter lookups: text `q`, `limit` (max 50), and `ids` to resolve selected values. */
export const adminOptionsQuerySchema = z.object({
  q: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((value) => (value ? value : undefined)),
  limit: z.coerce.number().int().min(1).max(ADMIN_OPTIONS_MAX).default(ADMIN_OPTIONS_MAX),
  ids: z
    .string()
    .optional()
    .transform((value) => (value ? value.split(",").map((id) => id.trim()) : undefined))
    .pipe(z.array(z.string().uuid()).max(ADMIN_OPTIONS_MAX).optional()),
});
export type AdminOptionsQuery = z.output<typeof adminOptionsQuerySchema>;

export interface BrandOption {
  id: string;
  nameEn: string;
  nameFa: string | null;
  /** The brand's public image URL, when it has one. */
  imageUrl?: string | null;
}

/** Scent notes and occasions share one option shape. */
export interface TaxonomyOption {
  id: string;
  nameEn: string;
  nameFa: string;
  /** The public image URL (scent notes only), when there is one. */
  imageUrl?: string | null;
}
