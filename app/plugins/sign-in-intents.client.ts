import { signInIntents } from "~/utils/sign-in-intent-runner";
import { localizedPath } from "~~/shared/utils/locale-path";
import { sanitizeReturnPath } from "~~/shared/utils/return-path";

// Intent handlers owned by the shell. `favorite` is registered by the favorites feature when it
// ships; until then a favorite intent is dropped with an explanation instead of being faked.
export default defineNuxtPlugin((nuxtApp) => {
  const lang = () => (nuxtApp.$i18n.locale.value === "en" ? "en" : "fa");
  // Checkout continues with the browser-local cart exactly as it is.
  signInIntents.register("checkout", () => {
    navigateTo(localizedPath("/checkout", lang()));
  });
  // Review composition resumes on the perfume page; the review feature focuses the form and never auto-submits.
  signInIntents.register("review", (intent) => {
    navigateTo(sanitizeReturnPath(intent.returnPath, localizedPath("/", lang())));
  });
});
