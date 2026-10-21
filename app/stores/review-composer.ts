import { defineStore } from "pinia";
import { INTENT_TTL_MS } from "~~/shared/utils/sign-in-intent";

/**
 * Client-owned state of a guest's `review` sign-in intent after sign-in (shop-page spec "Guest review
 * intent resumes after sign-in"): the perfume whose composer should open. The Reviews card for that
 * perfume takes it once, when it knows the account has no active review. It expires with the intent
 * (30 minutes) and nothing is ever stored on the server by it.
 */
export const useReviewComposerStore = defineStore("review-composer", {
  state: () => ({ request: null as { perfumeId: string; at: number } | null }),
  actions: {
    ask(perfumeId: string) {
      this.request = { perfumeId, at: Date.now() };
    },
    /** True once for the perfume that was asked about; a stale or other perfume's request is left alone or dropped. */
    take(perfumeId: string): boolean {
      const request = this.request;
      if (!request) return false;
      if (Date.now() - request.at >= INTENT_TTL_MS) {
        this.request = null;
        return false;
      }
      if (request.perfumeId !== perfumeId) return false;
      this.request = null;
      return true;
    },
    clear() {
      this.request = null;
    },
  },
});
