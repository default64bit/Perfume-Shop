import { z } from "zod";
import { MENU_LIMITS, menuEntrySchema } from "./catalog-menu";
import { perfumeCardSchema } from "./perfume-card";
import { popularItemsSchema } from "./popular";

/**
 * The aggregated public landing feed (landing spec, "Landing data loading"). Each section is an
 * envelope: `ok` with its data, or `failed` with nothing, so one broken section never takes the
 * page down. Each section's own ticket replaces its placeholder data schema below.
 */
export const LANDING_SECTIONS = ["hero", "offers", "popular", "notes", "faq"] as const;
export type LandingSectionKey = (typeof LANDING_SECTIONS)[number];

export const HERO_LIMIT = 10;
/** Notes are ordered by localized name, so each locale carries its own ordered list. */
export const notesDataSchema = z.object({
  fa: z.array(menuEntrySchema).max(MENU_LIMITS.notes),
  en: z.array(menuEntrySchema).max(MENU_LIMITS.notes),
});

const bilingual = z.object({ fa: z.string(), en: z.string() });
export const faqDataSchema = z.object({
  entries: z.array(z.object({ id: z.string(), question: bilingual, answer: bilingual })),
});

/** Each ticker and banner list holds at most this many Promotions (promotions spec "Landing Offers"). */
export const OFFERS_LIMIT = 10;
export const offerSchema = z.object({
  id: z.string(),
  title: bilingual,
  /** Banners only meaningfully use these; a blank subtitle is null. */
  subtitle: z.object({ fa: z.string(), en: z.string() }).nullable(),
  percentage: z.number().int().min(1).max(99),
  image: z
    .object({ url: z.string(), width: z.number().int().positive(), height: z.number().int().positive(), alt: bilingual })
    .nullable(),
});
export type Offer = z.infer<typeof offerSchema>;
/** The ticker lists titles; the banner pair lists the same shape with image and subtitle. */
export const offersDataSchema = z.object({
  ticker: z.array(offerSchema).max(OFFERS_LIMIT),
  banners: z.array(offerSchema).max(OFFERS_LIMIT),
});

export const heroDataSchema = z.object({ slides: z.array(perfumeCardSchema).max(HERO_LIMIT) });

const envelope = <T extends z.ZodType>(data: T) =>
  z.discriminatedUnion("status", [
    z.object({ status: z.literal("ok"), data }),
    z.object({ status: z.literal("failed") }),
  ]);

export const landingFeedSchema = z.object({
  hero: envelope(heroDataSchema),
  offers: envelope(offersDataSchema),
  /** The Women tab (the default); the other tabs load from the Popular endpoint. */
  popular: envelope(popularItemsSchema),
  notes: envelope(notesDataSchema),
  faq: envelope(faqDataSchema),
});

export type LandingFeed = z.infer<typeof landingFeedSchema>;
export type LandingSectionData = { [K in LandingSectionKey]: Extract<LandingFeed[K], { status: "ok" }>["data"] };
