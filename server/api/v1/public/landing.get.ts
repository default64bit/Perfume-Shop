import { createLandingFeedHandler } from "../../../services/landing-feed.handler";
import { buildHeroSection } from "../../../services/landing-hero.service";
import { buildFaqSection } from "../../../services/landing-faq.service";
import { buildNotesSection } from "../../../services/landing-notes.service";
import { emptyPopularRanking } from "../../../services/popular-ranking";

// Section builders are filled in by their own tickets; Popular is still an empty section until its
// ticket lands, so the page frame and failure isolation work end to end.
export default createLandingFeedHandler((event) => ({
  // Replaced by the Popular scoring service when the catalog effort ships it.
  hero: () => buildHeroSection({ db: useDb(), ranking: emptyPopularRanking, mediaBaseUrl: useRuntimeConfig(event).public.mediaBaseUrl }),
  popular: async () => ({}),
  notes: () => buildNotesSection({ db: useDb(), mediaBaseUrl: useRuntimeConfig(event).public.mediaBaseUrl }),
  faq: () => buildFaqSection({ db: useDb() }),
}));
