import { privateRouteRedirect } from "../../shared/utils/return-path";
import { resolveAuthSession } from "../utils/auth-session";

// Page requests only: a guest (or a visitor whose session expired) opening a private user route is
// sent to /sign-in with a validated return path; a signed-in visitor opening /sign-in is sent on.
// Everything else, the admin included, is untouched here.
export default defineEventHandler(async (event) => {
  if (event.method !== "GET" && event.method !== "HEAD") return;
  const url = getRequestURL(event);
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/_") || /\.[a-z0-9]+$/i.test(url.pathname)) return;

  // Cheap path test first so unrelated pages never touch the session store.
  const probe = privateRouteRedirect({ path: url.pathname, search: url.search, redirect: undefined, signedIn: false });
  const isSignIn = /^\/(en\/)?sign-in\/?$/.test(url.pathname);
  if (!probe && !isSignIn) return;

  const signedIn = Boolean(await resolveAuthSession(event));
  const target = privateRouteRedirect({
    path: url.pathname.replace(/(.)\/$/, "$1"),
    search: url.search,
    redirect: getQuery(event).redirect,
    signedIn,
  });
  if (!target) return;
  setResponseHeader(event, "cache-control", "private, no-store");
  return sendRedirect(event, target, 302);
});
