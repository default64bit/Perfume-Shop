import { createFavoriteIntentHandler } from "~/utils/favorite-intent";
import { FAVORITES_KEY, saveFavorite } from "~/composables/useFavorites";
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
  // Review composition resumes on the perfume page; the review feature focuses the form and never auto-submits.
  signInIntents.register("review", (intent) => {
    navigateTo(sanitizeReturnPath(intent.returnPath, localizedPath("/", lang())));
  });
});
