import { createLandingFeedHandler } from "../../../services/landing-feed.handler";

// Section builders are filled in by their own tickets (hero, Popular, Notes, FAQ); until then each
// returns an empty section so the page frame and failure isolation work end to end.
export default createLandingFeedHandler({
  hero: async () => ({}),
  popular: async () => ({}),
  notes: async () => ({}),
  faq: async () => ({}),
});
