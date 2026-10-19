import { z } from "zod";
import { perfumeCardSchema } from "./perfume-card";

/**
 * The aggregated public landing feed (landing spec, "Landing data loading"). Each section is an
 * envelope: `ok` with its data, or `failed` with nothing, so one broken section never takes the
 * page down. Each section's own ticket replaces its placeholder data schema below.
 */
export const LANDING_SECTIONS = ["hero", "popular", "notes", "faq"] as const;
export type LandingSectionKey = (typeof LANDING_SECTIONS)[number];

const placeholderData = z.object({});

export const HERO_LIMIT = 10;
export const heroDataSchema = z.object({ slides: z.array(perfumeCardSchema).max(HERO_LIMIT) });

const envelope = <T extends z.ZodType>(data: T) =>
  z.discriminatedUnion("status", [
    z.object({ status: z.literal("ok"), data }),
    z.object({ status: z.literal("failed") }),
  ]);

export const landingFeedSchema = z.object({
  hero: envelope(heroDataSchema),
  popular: envelope(placeholderData),
  notes: envelope(placeholderData),
  faq: envelope(placeholderData),
});

export type LandingFeed = z.infer<typeof landingFeedSchema>;
export type LandingSectionData = { [K in LandingSectionKey]: Extract<LandingFeed[K], { status: "ok" }>["data"] };
