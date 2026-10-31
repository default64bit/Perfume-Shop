import { createLandingFeedHandler } from "../../../services/landing-feed.handler";
import { buildHeroSection } from "../../../services/landing-hero.service";
import { buildFaqSection } from "../../../services/landing-faq.service";
import { buildOffersSection } from "../../../services/landing-offers.service";
import { buildPopularItems } from "../../../services/landing-popular.service";
import { buildNotesSection } from "../../../services/landing-notes.service";
import { tabFilter } from "../../../../shared/schemas/popular";
import { emptyPopularRanking } from "../../../services/popular-ranking";

export default createLandingFeedHandler((event) => ({
  // Replaced by the Popular scoring service when the catalog effort ships it.
  hero: () => buildHeroSection({ db: useDb(), ranking: emptyPopularRanking, mediaBaseUrl: useRuntimeConfig(event).public.mediaBaseUrl }),
  offers: () => buildOffersSection({ db: useDb(), mediaBaseUrl: useRuntimeConfig(event).public.mediaBaseUrl }),
  popular: () =>
    buildPopularItems({ db: useDb(), ranking: emptyPopularRanking, filter: tabFilter("women"), mediaBaseUrl: useRuntimeConfig(event).public.mediaBaseUrl }),
  notes: () => buildNotesSection({ db: useDb(), mediaBaseUrl: useRuntimeConfig(event).public.mediaBaseUrl }),
  faq: () => buildFaqSection({ db: useDb() }),
}));
