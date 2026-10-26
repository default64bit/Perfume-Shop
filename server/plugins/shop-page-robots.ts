import { applyShopPageRobots } from "../utils/shop-page-middleware";

// Makes the shop page's `noindex,follow` the last word on `X-Robots-Tag` (the SEO module writes its own).
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook("beforeResponse", (event) => applyShopPageRobots(event));
});
