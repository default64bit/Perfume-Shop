import { useQuery, useQueryClient } from "@tanstack/vue-query";
import { toast } from "vue-sonner";
import type { AddressInput, AddressListResponse, AddressResponse, AddressUpdateInput } from "~~/shared/schemas/address";
import { parseApiError, parseFieldErrors } from "~~/shared/utils/api-error-client";
import { addressErrorsFromServer, type AddressErrors } from "~~/shared/utils/address-form";
import { applyCreated, applyDefault, applyRemoved, applyUpdated } from "~~/shared/utils/addresses";

export const ADDRESSES_KEY = ["addresses"] as const;

// Untyped alias: Nitro's generated route typings are too deep to infer for these calls.
const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;

export type AddressSaveOutcome =
  | { status: "saved"; address: AddressResponse }
  | { status: "invalid"; errors: AddressErrors }
  /** The user already keeps the most addresses allowed (409). */
  | { status: "limit" }
  /** The address is gone (another tab removed it): the list is refreshed. */
  | { status: "missing" }
  | { status: "unauthenticated" }
  | { status: "failed" };

export type AddressActionOutcome = "done" | "unauthenticated" | "failed";

/**
 * The writes on saved addresses, with the list cache kept in step (so the Addresses page and the
 * checkout list update at once). Shared by the profile page and the address form dialog, which
 * checkout reuses. A `401` ends the session in the cache and reopens sign-in; other failures come
 * back as an outcome for the caller to show inline.
 */
export function useAddressActions() {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const sessionEnded = useEndedSession();

  const patchList = (change: (items: AddressResponse[]) => AddressResponse[]) => {
    if (queryClient.getQueryData<AddressListResponse>(ADDRESSES_KEY)) {
      queryClient.setQueryData<AddressListResponse>(ADDRESSES_KEY, (previous) => (previous ? { items: change(previous.items) } : previous));
    } else {
      void queryClient.invalidateQueries({ queryKey: ADDRESSES_KEY });
    }
  };

  async function save(input: AddressInput | AddressUpdateInput, id?: string): Promise<AddressSaveOutcome> {
    try {
      const address = (await request(id ? `/api/v1/me/addresses/${id}` : "/api/v1/me/addresses", { method: id ? "PATCH" : "POST", body: input })) as AddressResponse;
      patchList((items) => (id ? applyUpdated(items, address) : applyCreated(items, address)));
      return { status: "saved", address };
    } catch (error) {
      if (sessionEnded(error)) return { status: "unauthenticated" };
      const parsed = parseApiError(error);
      if (parsed.status === 409 && parsed.code === "address_limit_reached") return { status: "limit" };
      if (parsed.status === 404) {
        await queryClient.invalidateQueries({ queryKey: ADDRESSES_KEY });
        return { status: "missing" };
      }
      if (parsed.status === 400) {
        const errors = addressErrorsFromServer(parseFieldErrors(error));
        if (Object.keys(errors).length > 0) return { status: "invalid", errors };
      }
      return { status: "failed" };
    }
  }

  async function act(run: () => Promise<void>, failure: string): Promise<AddressActionOutcome> {
    try {
      await run();
      return "done";
    } catch (error) {
      if (sessionEnded(error)) return "unauthenticated";
      // A 404 means the address is already gone: show the list as it is now.
      if (parseApiError(error).status === 404) await queryClient.invalidateQueries({ queryKey: ADDRESSES_KEY });
      toast.error(t(failure));
      return "failed";
    }
  }

  return {
    create: (input: AddressInput) => save(input),
    update: (id: string, input: AddressUpdateInput) => save(input, id),
    /** Makes the address the default, with a confirming toast. */
    setDefault: (id: string) =>
      act(async () => {
        await request(`/api/v1/me/addresses/${id}/default`, { method: "PUT" });
        patchList((items) => applyDefault(items, id));
        toast.success(t("profile.addresses.defaultSet"));
      }, "profile.addresses.defaultFailed"),
    /** Deletes the address (past orders keep their own delivery details), with a confirming toast. */
    remove: (id: string) =>
      act(async () => {
        await request(`/api/v1/me/addresses/${id}`, { method: "DELETE" });
        patchList((items) => applyRemoved(items, id));
        toast.success(t("profile.addresses.removed"));
      }, "profile.addresses.removeFailed"),
  };
}

/**
 * The signed-in user's saved addresses, default first and then newest first. The profile page is a
 * private server-rendered page, so the list is fetched during SSR and hydrated: no skeleton flash.
 */
export function useAddresses() {
  const queryClient = useQueryClient();
  const session = useAuthSession();
  const requestFetch = import.meta.server ? useRequestFetch() : null;

  const query = useQuery({
    queryKey: ADDRESSES_KEY,
    queryFn: () => (requestFetch ?? $fetch)<AddressListResponse>("/api/v1/me/addresses", { headers: { accept: "application/json" } }),
    staleTime: 30_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  // Registered on the server AND the client for the same reason as `useAuthSession`: matching ids.
  onServerPrefetch(async () => {
    await query.suspense();
  });
  // Another account must never see this one's cached addresses.
  watch(
    () => session.isGuest.value,
    (guest) => {
      if (guest) queryClient.removeQueries({ queryKey: ADDRESSES_KEY });
    },
  );

  return {
    items: computed(() => query.data.value?.items ?? []),
    hasData: computed(() => query.data.value !== undefined),
    isPending: computed(() => query.isPending.value),
    isError: computed(() => query.isError.value),
    retry: () => query.refetch(),
    ...useAddressActions(),
  };
}
