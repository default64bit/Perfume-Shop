import { defineEventHandler } from "h3";
import { requestLogger } from "../utils/logger";
import { getLandingFeed, type LandingSectionBuilders } from "./landing-feed.service";

/**
 * The public landing feed handler. Public read: no session, no cookie, no audit. The cache header
 * comes from the allowlisted route rule (`public, s-maxage=60, stale-while-revalidate=300`).
 */
export const createLandingFeedHandler = (builders: LandingSectionBuilders) =>
  defineEventHandler((event) => {
    const logger = requestLogger(event);
    return getLandingFeed({ builders, log: (message, fields) => logger.error(message, fields) });
  });
