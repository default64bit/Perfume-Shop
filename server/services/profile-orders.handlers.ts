import { defineEventHandler, getQuery, getRouterParams, setResponseHeader, type H3Event } from "h3";
import { z } from "zod";
import { profileOrdersQuerySchema, type OrderCountsResponse, type OrderDetail, type OrderListResponse } from "../../shared/schemas/profile-orders";
import type { OrderState } from "../../shared/constants/database-enums";
import { DomainError, validationFailed } from "../utils/domain-errors";
import { authorizeUser } from "./authorization";
import type { ResolvedSession } from "./session.service";

export interface ProfileOrdersHandlerDeps {
  resolveSession: (event: H3Event) => Promise<ResolvedSession | null>;
  orders: {
    list: (userId: string, input: { state?: OrderState; cursor?: string }) => Promise<OrderListResponse>;
    get: (userId: string, orderId: string) => Promise<OrderDetail>;
    counts: (userId: string) => Promise<OrderCountsResponse>;
  };
}

const idSchema = z.string().uuid();

/**
 * The shopper's order reads (profile spec "Orders list", "Order dialog"). A guest gets 401 before anything
 * is read; the owner is always the session's user whatever the client sends (the only inputs are the state
 * filter and the cursor); another shopper's order and anything that is not an order id are `404`; every
 * answer is `private, no-store`.
 */
export function createProfileOrdersHandlers({ resolveSession, orders }: ProfileOrdersHandlerDeps) {
  const user = async (event: H3Event) => {
    setResponseHeader(event, "cache-control", "private, no-store");
    return authorizeUser(await resolveSession(event));
  };
  return {
    list: defineEventHandler(async (event): Promise<OrderListResponse> => {
      const { userId } = await user(event);
      const query = profileOrdersQuerySchema.safeParse(getQuery(event));
      if (!query.success) throw validationFailed(Object.fromEntries(query.error.issues.map((issue) => [String(issue.path[0] ?? "query"), ["invalid"]])));
      return orders.list(userId, { ...(query.data.state ? { state: query.data.state } : {}), ...(query.data.cursor ? { cursor: query.data.cursor } : {}) });
    }),
    counts: defineEventHandler(async (event): Promise<OrderCountsResponse> => {
      const { userId } = await user(event);
      return orders.counts(userId);
    }),
    get: defineEventHandler(async (event): Promise<OrderDetail> => {
      const { userId } = await user(event);
      const id = idSchema.safeParse(getRouterParams(event).id);
      if (!id.success) throw new DomainError(404, "Not Found", "order_not_found");
      return orders.get(userId, id.data);
    }),
  };
}
