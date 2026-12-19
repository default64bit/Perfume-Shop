import { z } from "zod";

const link = z.object({ platform: z.string().min(1), url: z.string().regex(/^https?:\/\//i) });
const perLocale = z.object({ fa: z.string().min(1).optional(), en: z.string().min(1).optional() });

/** Absent fields are omitted (never null or ""); both locales travel in one response. */
export const siteInfoSchema = z.object({
  contact: z
    .object({
      phone: z.string().min(1).optional(),
      email: z.string().min(1).optional(),
      hours: perLocale.optional(),
      address: perLocale.optional(),
      // Locale-neutral; present only while at least one address exists. Pages show it beside the active language's address.
      mapsUrl: z.string().regex(/^https?:\/\//i).optional(),
    })
    .optional(),
  links: z
    .object({
      messaging: z.array(link).min(1).optional(),
      social: z.array(link).min(1).optional(),
    })
    .optional(),
  hasFaqs: z.boolean(),
  hasBlogArticles: z.object({ fa: z.boolean(), en: z.boolean() }),
});

export type SiteInfo = z.infer<typeof siteInfoSchema>;
