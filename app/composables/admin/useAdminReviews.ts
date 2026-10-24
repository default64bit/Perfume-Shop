import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { useInvalidateNavCounts } from "~/composables/admin/useAdminNavCounts";
import type { ReviewAction } from "~~/shared/utils/review-actions";
import { parseApiError } from "~~/shared/utils/api-error-client";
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

/**
 * Verify, reject and hide one review. A success refetches the lists (the tab and its Pending count)
 * and the menu badge together; errors surface to the caller (the dialog or the page).
 */
export function useReviewModeration() {
  const queryClient = useQueryClient();
  const invalidateNavCounts = useInvalidateNavCounts();
  return useMutation({
    mutationFn: ({ id, action, reason }: { id: string; action: ReviewAction; reason?: string }) =>
      request(`/api/v1/admin/reviews/${id}/${action}`, { method: "POST", body: action === "verify" ? {} : { reason } }) as Promise<AdminReviewItem>,
    onSuccess: () => Promise.all([queryClient.invalidateQueries({ queryKey: ADMIN_REVIEWS_KEY }), invalidateNavCounts()]),
    // A conflict means another moderator decided first: show the current state.
    onError: (error) => {
      if (parseApiError(error).status === 409) void queryClient.invalidateQueries({ queryKey: ADMIN_REVIEWS_KEY });
    },
  });
}
