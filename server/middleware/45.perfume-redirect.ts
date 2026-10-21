import { resolvePerfumeRedirect } from "../utils/perfume-redirect";

// A historical perfume slug answers a permanent redirect to the current one before the page renders.
export default defineEventHandler(async (event) => {
  if (event.method !== "GET" && event.method !== "HEAD") return;
  const url = getRequestURL(event);
  if (!url.pathname.includes("/perfume/")) return;
  const target = await resolvePerfumeRedirect(useDb(), url.pathname, url.search);
  if (target) return sendRedirect(event, target, 301);
});
