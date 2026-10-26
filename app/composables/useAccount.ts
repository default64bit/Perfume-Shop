import { useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { toast } from "vue-sonner";
import type { AccountResponse } from "~~/shared/schemas/account";
import { parseFieldErrors } from "~~/shared/utils/api-error-client";
import { fieldErrorsFromServer, type NameErrors, type NameValues } from "~~/shared/utils/account-form";
import { isUnauthenticatedError } from "~/utils/account-intent";
import { useSignInDialogStore } from "~/stores/sign-in-dialog";
import { AUTH_SESSION_KEY, useSessionCache } from "~/composables/useAuthSession";
import type { SessionPayload } from "~~/shared/utils/session-state";

export const ACCOUNT_KEY = ["account"] as const;

// Untyped alias: Nitro's generated route typings are too deep to infer for this call.
const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;

export type SaveOutcome = { status: "saved" } | { status: "invalid"; errors: NameErrors } | { status: "unauthenticated" } | { status: "failed" };

/**
 * The signed-in user's account (names and sign-in phone) and the save of the two names. The page is a
 * private server-rendered page, so the account is fetched during SSR and hydrated: no skeleton flash.
 * A saved account replaces the cache and the session payload's names, so the header avatar initial
 * changes without a reload. A `401` mid-save ends the session in the cache and reopens the sign-in
 * dialog with the save as the intent (the profile resumes; nothing is saved for the person).
 */
export function useAccount() {
  const { t } = useI18n();
  const route = useRoute();
  const queryClient = useQueryClient();
  const session = useAuthSession();
  const sessionCache = useSessionCache();
  const dialog = useSignInDialogStore();
  const requestFetch = import.meta.server ? useRequestFetch() : null;

  const query = useQuery({
    queryKey: ACCOUNT_KEY,
    queryFn: () => (requestFetch ?? $fetch)<AccountResponse>("/api/v1/me/account", { headers: { accept: "application/json" } }),
    staleTime: 30_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  // Registered on the server AND the client for the same reason as `useAuthSession`: matching ids.
  onServerPrefetch(async () => {
    await query.suspense();
  });
  // Another account must never see this one's cached data.
  watch(
    () => session.isGuest.value,
    (guest) => {
      if (guest) queryClient.removeQueries({ queryKey: ACCOUNT_KEY });
    },
  );

  const mutation = useMutation({
    mutationFn: (values: NameValues) => request("/api/v1/me/account", { method: "PATCH", body: values }) as Promise<AccountResponse>,
    onSuccess: (saved) => {
      queryClient.setQueryData(ACCOUNT_KEY, saved);
      queryClient.setQueryData<SessionPayload>(AUTH_SESSION_KEY, (previous) =>
        previous?.user ? { ...previous, user: { ...previous.user, givenName: saved.givenName, familyName: saved.familyName } } : previous,
      );
    },
    retry: false,
  });

  async function save(values: NameValues): Promise<SaveOutcome> {
    try {
      await mutation.mutateAsync(values);
      toast.success(t("profile.account.saved"));
      return { status: "saved" };
    } catch (error) {
      if (isUnauthenticatedError(error)) {
        sessionCache.clear();
        dialog.open({ intent: { kind: "account", payload: null, returnPath: route.fullPath } });
        return { status: "unauthenticated" };
      }
      const status = (error as { status?: number; statusCode?: number })?.status ?? (error as { statusCode?: number })?.statusCode;
      const errors = status === 400 ? fieldErrorsFromServer(parseFieldErrors(error)) : {};
      if (Object.keys(errors).length > 0) return { status: "invalid", errors };
      toast.error(t("profile.account.saveFailed"));
      return { status: "failed" };
    }
  }

  return {
    account: query.data,
    isPending: computed(() => query.isPending.value),
    isError: computed(() => query.isError.value),
    retry: () => query.refetch(),
    save,
    isSaving: mutation.isPending,
  };
}
