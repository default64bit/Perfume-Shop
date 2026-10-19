import { isAdminAddress } from "../../shared/utils/admin-access";
import { apiCacheControlFor, isPrivatePagePath, isSharedCachedPagePath } from "../../shared/utils/route-rules";
import { applyHttpPolicy } from "../utils/http-policy";

// Last line of defence for the cache invariants of ADR-0023, applied to the outgoing response so a
// forgetful handler cannot make a private response cacheable or a cached page per-visitor.
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook("beforeResponse", (event) => {
    applyHttpPolicy(event, {
      apiCacheControlFor,
      // The admin address matches in any letter case, which the route rules do not.
      isPrivatePagePath: (path) => isPrivatePagePath(path) || isAdminAddress(path),
      isSharedCachedPagePath,
    });
  });
});
