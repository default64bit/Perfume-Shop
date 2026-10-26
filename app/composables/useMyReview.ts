import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { toast } from "vue-sonner";
import type { MyReviewState, SubmitReviewInput } from "~~/shared/schemas/review-write";
import { useSignInDialogStore } from "~/stores/sign-in-dialog";

export const myReviewKey = (perfumeId: string) => ["my-review", perfumeId] as const;

/** Unsent review text and ranking per perfume, kept in memory until the review is submitted. */
const drafts = reactive(new Map<string, { ranking: number | null; body: string }>());
/** Forgets every unsent draft (sign-out, tests). */
export const clearReviewDrafts = () => drafts.clear();
export function useReviewDraft(perfumeId: Ref<string>) {
  const draft = computed(() => {
    if (!drafts.has(perfumeId.value)) drafts.set(perfumeId.value, { ranking: null, body: "" });
    return drafts.get(perfumeId.value)!;
  });
  return { draft, discard: () => drafts.delete(perfumeId.value) };
}

// Untyped alias: Nitro's generated route typings are too deep to infer for these calls.
const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;

/**
 * The signed-in shopper's own review state of one perfume (`none`, `pending` or `verified`; one
 * private call made after the session read) and the submission of a new review. Guests make no call.
 * Cached answers are dropped on sign-out so they never reach the next account.
 */
export function useMyReview(perfumeId: Ref<string>, slug: Ref<string>) {
  const { t } = useI18n();
  const session = useAuthSession();
  const queryClient = useQueryClient();
  const dialog = useSignInDialogStore();
  // The router's current route, not `useRoute()`: behind the product dialog `useRoute()` is still the shop.
  const currentRoute = useRouter().currentRoute;

  const query = useQuery({
    queryKey: computed(() => myReviewKey(perfumeId.value)),
    queryFn: () => request(`/api/v1/me/reviews/${perfumeId.value}`, { headers: { accept: "application/json" } }) as Promise<MyReviewState>,
    enabled: computed(() => import.meta.client && session.isSignedIn.value),
    staleTime: 30_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  watch(
    () => session.isGuest.value,
    (guest) => {
      if (!guest) return;
      queryClient.removeQueries({ queryKey: ["my-review"] });
      clearReviewDrafts();
    },
  );

  const status = computed<MyReviewState["status"] | undefined>(() => query.data.value?.status);

  const mutation = useMutation({
    mutationFn: (input: SubmitReviewInput) => request(`/api/v1/me/reviews/${perfumeId.value}`, { method: "POST", body: input }) as Promise<MyReviewState>,
    onSuccess: () => {
      queryClient.setQueryData<MyReviewState>(myReviewKey(perfumeId.value), { status: "pending" });
      // The perfume's own rating and list are unchanged: a pending review is never shown to anyone.
      toast.success(t("shop.perfume.reviews.composer.sentTitle"), { description: t("shop.perfume.reviews.composer.sentBody") });
    },
    retry: false,
  });

  /** Sends the review. Resolves with how it ended; a 409 is not an error (the card switches state). */
  async function submit(input: SubmitReviewInput): Promise<"sent" | "exists" | "failed"> {
    try {
      await mutation.mutateAsync(input);
      return "sent";
    } catch (error) {
      const code = (error as { statusCode?: number; status?: number })?.statusCode ?? (error as { status?: number })?.status;
      if (code === 409) {
        await queryClient.invalidateQueries({ queryKey: myReviewKey(perfumeId.value) });
        return "exists";
      }
      if (code === 401) {
        dialog.open({ intent: { kind: "review", payload: { perfumeId: perfumeId.value, slug: slug.value }, returnPath: currentRoute.value.fullPath } });
        return "failed";
      }
      toast.error(t(code === 429 ? "shop.perfume.reviews.composer.rateLimited" : "shop.perfume.reviews.composer.failed"));
      return "failed";
    }
  }

  return { status, isLoading: computed(() => query.isPending.value && query.fetchStatus.value !== "idle"), isSignedIn: session.isSignedIn, isGuest: session.isGuest, submit, isSending: mutation.isPending };
}
