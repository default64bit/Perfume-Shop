import { useQuery } from "@tanstack/vue-query";
import type { AccountResponse } from "~~/shared/schemas/account";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { ACCOUNT_KEY } from "~/composables/useAccount";

/**
 * A signed-in shopper's names and verified phone for the Contact form (contact-page spec "Message form"). Read on
 * the client only: the Contact page is shared-cached, so none of this may be in its HTML. A guest reads nothing.
 */
export function useContactPrefill() {
  const { locale } = useI18n();
  const session = useAuthSession();
  const query = useQuery({
    queryKey: ACCOUNT_KEY,
    queryFn: () => $fetch<AccountResponse>("/api/v1/me/account", { headers: { accept: "application/json" } }),
    enabled: computed(() => import.meta.client && session.isSignedIn.value),
    staleTime: 30_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  const values = computed(() => {
    const account = query.data.value;
    if (!account || !session.isSignedIn.value) return null;
    // The sign-in phone in its local form (`09...`), in the page's digits; the schema reads any digit script.
    const local = account.phone.startsWith("+98") ? `0${account.phone.slice(3)}` : account.phone;
    return { givenName: account.givenName ?? "", familyName: account.familyName ?? "", phone: toLocaleDigits(local, locale.value === "en" ? "en" : "fa") };
  });
  return { values, signedIn: session.isSignedIn };
}
