import { createFavoriteIntentHandler } from "~/utils/favorite-intent";
import { FAVORITES_KEY, saveFavorite } from "~/composables/useFavorites";
import { useReviewComposerStore } from "~/stores/review-composer";
import { signInIntents } from "~/utils/sign-in-intent-runner";
import { localizedPath } from "~~/shared/utils/locale-path";
import { sanitizeReturnPath } from "~~/shared/utils/return-path";

// Intent handlers: the shell owns checkout and review; a guest's favorite saves once after sign-in.
export default defineNuxtPlugin((nuxtApp) => {
  const lang = () => (nuxtApp.$i18n.locale.value === "en" ? "en" : "fa");
  signInIntents.register(
    "favorite",
    createFavoriteIntentHandler({
      save: saveFavorite,
      refresh: () => nuxtApp.$queryClient.invalidateQueries({ queryKey: FAVORITES_KEY }),
    }),
  );
  // Checkout continues with the browser-local cart exactly as it is.
  signInIntents.register("checkout", () => {
    navigateTo(localizedPath("/checkout", lang()));
  });
  // Review composition resumes on the same perfume: the Reviews card opens an empty composer once it
  // knows the account has no active review. Nothing is stored and nothing is submitted here. Only when
  // the sign-in happened elsewhere (the sign-in page) does it navigate back to the perfume first.
  signInIntents.register("review", (intent) => {
    const payload = intent.payload as { perfumeId?: unknown } | null;
    if (typeof payload?.perfumeId === "string") useReviewComposerStore().ask(payload.perfumeId);
    const target = sanitizeReturnPath(intent.returnPath, localizedPath("/", lang()));
    if (target !== nuxtApp.$router.currentRoute.value.fullPath) navigateTo(target);
  });
});
