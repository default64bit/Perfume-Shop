import { useQuery } from "@tanstack/vue-query";
import type { SiteInfo } from "~~/shared/schemas/site-info";
import { isPrivatePagePath } from "~~/shared/utils/route-rules";
import { siteInfoVisibility } from "~~/shared/utils/site-info";

export const SITE_INFO_KEY = ["site-info"] as const;

/**
 * The public site-info feed through Vue Query. On shared-cached SEO pages it is fetched during SSR
 * (it is the same for every visitor, so the HTML stays identical) and reused on the client; on
 * private pages the server skips it and the shell parts render skeletons until the client read
 * settles. A failed read hides every optional part and never blocks the page.
 */
export function useSiteInfo() {
  const route = useRoute();
  const requestFetch = import.meta.server ? useRequestFetch() : null;
  const enabled = import.meta.client || !isPrivatePagePath(route.path);

  const query = useQuery({
    queryKey: SITE_INFO_KEY,
    queryFn: () =>
      (requestFetch ?? $fetch)<SiteInfo>("/api/v1/public/site-info", { headers: { accept: "application/json" } }),
    enabled,
    staleTime: 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  // Registered on the server AND the client (it never runs on the client): Vue's useId() adds a path
  // segment to every component with a server-prefetch hook, so a server-only registration makes this
  // component and its descendants generate different ids than the client (hydration id mismatches).
  onServerPrefetch(async () => {
    if (enabled) await query.suspense();
  });

  const info = computed(() => query.data.value);
  return {
    info,
    isLoading: computed(() => query.isPending.value),
    /** Settles when the read has (even when it failed): pages that must not shift await it, then render what arrived. */
    settled: async () => {
      if (enabled) await query.suspense().catch(() => undefined);
    },
    visibility: computed(() => siteInfoVisibility(info.value)),
  };
}
