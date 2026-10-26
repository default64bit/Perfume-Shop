import { useQuery } from "@tanstack/vue-query";
import { LANDING_SECTIONS, type LandingFeed, type LandingSectionKey } from "~~/shared/schemas/landing";

export const LANDING_FEED_KEY = ["landing-feed"] as const;

/**
 * The aggregated public landing feed through Vue Query. It is fetched during SSR (the feed is the
 * same for every visitor, so the shared-cached HTML stays identical) and reused on the client. The
 * cached HTML may carry a failed section for up to a minute, so once the client has hydrated it
 * re-fetches a single time if any section (or the whole request) failed.
 */
export function useLandingFeed() {
  const requestFetch = import.meta.server ? useRequestFetch() : null;
  const query = useQuery({
    queryKey: LANDING_FEED_KEY,
    queryFn: () => (requestFetch ?? $fetch)<LandingFeed>("/api/v1/public/landing", { headers: { accept: "application/json" } }),
    staleTime: 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  });
  // Registered on the server AND the client (it never runs on the client): Vue's useId() adds a path
  // segment to every component with a server-prefetch hook, so a server-only registration makes this
  // component and its descendants generate different ids than the client (hydration id mismatches).
  onServerPrefetch(async () => {
    await query.suspense();
  });

  // `pending` only exists on the client while the first request is in flight (client-side
  // navigation); on a server-rendered visit the data is already there.
  const section = <K extends LandingSectionKey>(key: K): LandingFeed[K] | { status: "failed" } | { status: "pending" } => {
    const data = query.data.value;
    if (data) return data[key];
    return query.isError.value ? { status: "failed" } : { status: "pending" };
  };
  const hasFailure = () => query.isError.value || LANDING_SECTIONS.some((key) => section(key).status === "failed");

  onMounted(() => {
    if (hasFailure()) void query.refetch();
  });

  return { section, isError: query.isError, retry: () => query.refetch() };
}
