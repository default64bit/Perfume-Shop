import {
  LANDING_SECTIONS,
  type LandingFeed,
  type LandingSectionData,
  type LandingSectionKey,
} from "../../shared/schemas/landing";

export type LandingSectionBuilders = { [K in LandingSectionKey]: () => Promise<LandingSectionData[K]> };

export interface LandingFeedDeps {
  builders: LandingSectionBuilders;
  /** Structured error log carrying the request's correlation id (see `requestLogger`). */
  log: (message: string, fields: Record<string, unknown>) => void;
}

/**
 * Builds every landing section independently. A section that rejects (or throws while starting) is
 * returned as `{ status: "failed" }` and logged; the other sections are unaffected and the error
 * detail never reaches the response.
 */
export async function getLandingFeed({ builders, log }: LandingFeedDeps): Promise<LandingFeed> {
  const entries = await Promise.all(
    LANDING_SECTIONS.map(async (section) => {
      try {
        return [section, { status: "ok", data: await builders[section]() }] as const;
      } catch (error) {
        log("landing section failed", { section, error: error instanceof Error ? error.message : String(error) });
        return [section, { status: "failed" }] as const;
      }
    }),
  );
  return Object.fromEntries(entries) as LandingFeed;
}
