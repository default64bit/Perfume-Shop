import { keepPreviousData, useQuery } from "@tanstack/vue-query";
import type { AdminReviewItem, AdminReviewList } from "~~/shared/schemas/admin-reviews";
import { reviewListApiQuery, type ReviewListState } from "~~/shared/utils/review-list-url";

export const ADMIN_REVIEWS_KEY = ["admin", "reviews"] as const;

// Untyped alias: Nitro's generated route typings are too deep to infer for these calls.
const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;

/** One tab of the moderation queue; the previous rows stay while the next page or filter loads. */
export function useAdminReviewsList(state: Ref<ReviewListState>) {
  return useQuery({
    queryKey: computed(() => [...ADMIN_REVIEWS_KEY, "list", JSON.stringify(reviewListApiQuery(state.value))] as const),
    queryFn: () => request("/api/v1/admin/reviews", { query: reviewListApiQuery(state.value), headers: { accept: "application/json" } }) as Promise<AdminReviewList>,
    placeholderData: keepPreviousData,
    // Client-only: a server-side run has no session cookie, so its 401 would flip the session-ended
    // dialog on in the server-rendered state. The page shows its loading skeleton until hydration.
    enabled: import.meta.client,
    retry: false,
  });
}

/** One review by id, for a deep link to a review that is not on the current page. */
export function useAdminReview(id: Ref<string | undefined>, enabled: Ref<boolean>) {
  return useQuery({
    queryKey: computed(() => [...ADMIN_REVIEWS_KEY, "one", id.value] as const),
    queryFn: () => request(`/api/v1/admin/reviews/${id.value}`, { headers: { accept: "application/json" } }) as Promise<AdminReviewItem>,
    enabled: computed(() => import.meta.client && Boolean(id.value) && enabled.value),
    retry: false,
  });
}
