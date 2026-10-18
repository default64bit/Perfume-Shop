import { getSiteInfo } from "../../../services/site-info.service";

// Public read: no session, no cookie, no audit. The cache header comes from the route rule for this
// allowlisted path (`public, s-maxage=60, stale-while-revalidate=300`).
export default defineEventHandler(() => getSiteInfo({ db: useDb() }));
