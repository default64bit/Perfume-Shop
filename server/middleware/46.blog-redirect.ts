import { getRequestURL, sendRedirect, setResponseHeader } from "h3";
import { BLOG_REDIRECT_CACHE_CONTROL, resolveBlogRedirect } from "../utils/blog-redirect";

// Historical Blog category & Article slugs answer 301 Moved Permanently with `Cache-Control: public, max-age=300`
// before page rendering. Unpublished locales return null here so the page renders 404.
export default defineEventHandler(async (event) => {
  if (event.method !== "GET" && event.method !== "HEAD") return;
  const url = getRequestURL(event);
  if (!url.pathname.startsWith("/blog/") && !url.pathname.startsWith("/en/blog/")) return;
  const target = await resolveBlogRedirect(useDb(), url.pathname, url.search);
  if (target) {
    setResponseHeader(event, "cache-control", BLOG_REDIRECT_CACHE_CONTROL);
    return sendRedirect(event, target, 301);
  }
});
