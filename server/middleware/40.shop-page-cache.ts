import { randomUUID } from "node:crypto";
import { createShopPageCache, toRenderedPage } from "../utils/shop-page-cache";
import { createShopPageMiddleware } from "../utils/shop-page-middleware";

// The shop catalog's shared page cache (see `server/utils/shop-page-cache.ts`). The cache renders a
// state through the normal renderer as an anonymous visitor: the only header it sends is the
// per-process secret that makes this middleware step aside, so no cookie or other visitor header can
// reach a page that is then shared.
const INTERNAL_HEADER = "x-shop-page-render";
const token = randomUUID();

const cache = createShopPageCache({
  render: async (url) => toRenderedPage(await useNitroApp().localFetch(url, { headers: { [INTERNAL_HEADER]: token, accept: "text/html" } })),
});

export default createShopPageMiddleware({ cache, internalHeader: INTERNAL_HEADER, token });
