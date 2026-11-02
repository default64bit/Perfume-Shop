import { useQuery } from "@tanstack/vue-query";
import type { PublicAbout } from "~~/shared/schemas/admin-shop-content";
import { localizedAbout } from "~~/shared/utils/about-page";

export const ABOUT_KEY = ["public-about"] as const;

/**
 * The public About read through Vue Query (about-page spec "Data and failure"). It is fetched during SSR (the
 * response is the same for every visitor, so the shared-cached HTML stays identical) and reused on the client.
 * `published: false` (never saved) is a successful read; a failed read is `isError`, never the "not available" view.
 */
export function useAbout() {
  const { locale } = useI18n();
  const requestFetch = import.meta.server ? useRequestFetch() : null;
  const query = useQuery({
    queryKey: ABOUT_KEY,
    queryFn: () => (requestFetch ?? $fetch)<PublicAbout>("/api/v1/public/about", { headers: { accept: "application/json" } }),
    staleTime: 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  // Registered on the server AND the client (it never runs on the client): Vue's useId() adds a path
  // segment to every component with a server-prefetch hook, so a server-only registration makes this
  // component and its descendants generate different ids than the client (hydration id mismatches).
  onServerPrefetch(async () => {
    await query.suspense().catch(() => undefined);
  });

  const lang = computed(() => (locale.value === "en" ? "en" : "fa"));
  const about = computed(() => localizedAbout(query.data.value, lang.value));
  return {
    about,
    /** The read succeeded and About has never been saved. */
    unpublished: computed(() => query.data.value !== undefined && !query.data.value.published),
    isError: computed(() => query.isError.value && query.data.value === undefined),
    isPending: computed(() => query.isPending.value),
    /** Settles when the read has (even when it failed). */
    settled: () => query.suspense().catch(() => undefined),
    retry: () => query.refetch(),
  };
}
