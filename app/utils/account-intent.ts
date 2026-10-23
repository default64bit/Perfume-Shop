import type { SignInIntent } from "~~/shared/utils/sign-in-intent";
import { parseApiError } from "~~/shared/utils/api-error-client";
import { sanitizeReturnPath } from "~~/shared/utils/return-path";

/** An authenticated request that answered `401 unauthenticated`: the session ended mid-action. */
export function isUnauthenticatedError(error: unknown): boolean {
  const parsed = parseApiError(error);
  return parsed.status === 401 && parsed.code === "unauthenticated";
}

export interface AccountIntentDeps {
  /** Re-reads the account: the person who signed in again may be a different user. */
  refresh: () => unknown;
  navigate: (path: string) => unknown;
  currentPath: () => string;
  /** Where to go when the return path is unsafe. */
  fallback: string;
}

/**
 * The sign-in intent handler for an account save that met a `401`: the profile resumes with the form
 * as the person left it and nothing is saved on their behalf, because the account that signs in may
 * not be the one the typed names belong to (like a review, it resumes but never submits).
 */
export function createAccountIntentHandler({ refresh, navigate, currentPath, fallback }: AccountIntentDeps) {
  return async (intent: SignInIntent) => {
    await refresh();
    const target = sanitizeReturnPath(intent.returnPath, fallback);
    if (target !== currentPath()) await navigate(target);
  };
}
