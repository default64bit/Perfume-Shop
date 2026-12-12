import { createProfileOrdersHandlers } from "../services/profile-orders.handlers";
import { countProfileOrders, getProfileOrder, listProfileOrders } from "../services/profile-orders.service";
import { resolveAuthSession } from "./auth-session";
import { useDb } from "./db";
import { maxRedirectsFor } from "./payments";

/** The production wiring of the shopper's order reads: real session resolution, database and media origin. */
export const profileOrdersHandlers = createProfileOrdersHandlers({
  resolveSession: resolveAuthSession,
  orders: {
    list: (userId, input) => listProfileOrders({ db: useDb(), userId, mediaBaseUrl: useRuntimeConfig().public.mediaBaseUrl, ...input }),
    counts: (userId) => countProfileOrders({ db: useDb(), userId }),
    get: (userId, orderId) => getProfileOrder({ db: useDb(), userId, orderId, mediaBaseUrl: useRuntimeConfig().public.mediaBaseUrl, maxRedirects: maxRedirectsFor }),
  },
});
