import { toast } from "vue-sonner";
import { signInIntents } from "~/utils/sign-in-intent-runner";
import { localizedPath } from "~~/shared/utils/locale-path";
import { sanitizeReturnPath } from "~~/shared/utils/return-path";
import { useSignInDialogStore } from "~/stores/sign-in-dialog";

const isSignInPage = (path: string) => /^\/(en\/)?sign-in\/?$/.test(path);

/**
 * What happens after the session is established: the pending intent runs exactly once, and on the
 * `/sign-in` page the visitor leaves it for `redirect`, else the intent's return path, else home.
 * The browser-local cart is never read or written here.
 */
export function useSignInOutcome() {
  const { t, locale } = useI18n();
  const route = useRoute();
  const store = useSignInDialogStore();

  async function finishSignIn() {
    const onPage = isSignInPage(route.path);
    const home = localizedPath("/", locale.value === "en" ? "en" : "fa");
    const pending = store.intent;
    const destination = onPage
      ? route.query.redirect !== undefined
        ? sanitizeReturnPath(route.query.redirect, home)
        : sanitizeReturnPath(pending?.returnPath, home)
      : null;

    const outcome = await signInIntents.run(store);
    if (outcome.status === "dropped") toast.info(t("auth.signIn.intentDropped"));
    // A handler that navigated away has already left the sign-in page.
    if (onPage && isSignInPage(route.path)) await navigateTo(destination ?? home);
  }

  return { finishSignIn };
}
