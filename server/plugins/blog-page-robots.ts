import { applyBlogPageRobots } from "../utils/blog-page-cache";

// Ensures Blog pages' per-request `X-Robots-Tag: noindex, follow` (unknown query params / empty views)
// wins over `@nuxtjs/robots`'s default header.
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook("beforeResponse", (event) => applyBlogPageRobots(event));
});
