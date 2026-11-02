import { getPublicAbout } from "../../../services/admin-shop-content.service";

// Public read: no session, no cookie, no audit. The cache header comes from the route rule for this
// allowlisted path (`public, s-maxage=60, stale-while-revalidate=300`).
export default defineEventHandler(() => getPublicAbout({ db: useDb(), mediaBaseUrl: useRuntimeConfig().public.mediaBaseUrl }));
