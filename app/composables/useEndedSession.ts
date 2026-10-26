import { isUnauthenticatedError } from "~/utils/account-intent";
import { useSignInDialogStore } from "~/stores/sign-in-dialog";

/**
 * The shared answer to a `401 unauthenticated` in the middle of an action (authentication spec): the
 * session cache flips to guest and the sign-in dialog reopens with the profile as the intent, which
 * resumes the page and never repeats the action for the person (the account that signs in again may
 * not be the one it was meant for). Returns true when the error was that 401, so the caller stops.
 */
export function useEndedSession() {
  const route = useRoute();
  const sessionCache = useSessionCache();
  const dialog = useSignInDialogStore();
  return (error: unknown): boolean => {
    if (!isUnauthenticatedError(error)) return false;
    sessionCache.clear();
    dialog.open({ intent: { kind: "account", payload: null, returnPath: route.fullPath } });
    return true;
  };
}
