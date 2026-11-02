import { defineEventHandler, getRouterParam, setResponseHeader, setResponseStatus, type H3Event } from "h3";
import { z } from "zod";
import { topupCreateSchema, type TopupCreateInput, type TopupCreatedResponse, type TopupRedirectResponse, type TopupResultResponse } from "../../shared/schemas/topup";
import { DomainError } from "../utils/domain-errors";
import { parseBody } from "../utils/parse-body";
import { authorizeUser } from "./authorization";
import type { ResolvedSession } from "./session.service";

export interface TopupHandlerDeps {
  resolveSession: (event: H3Event) => Promise<ResolvedSession | null>;
  topups: {
    create: (userId: string, input: TopupCreateInput) => Promise<TopupCreatedResponse>;
    continuePayment: (userId: string, intentId: string) => Promise<TopupRedirectResponse>;
    result: (userId: string, intentId: string) => Promise<TopupResultResponse>;
  };
}

const idSchema = z.string().uuid();

/**
 * The shopper's top-up endpoints (wallet spec "The top-up lifecycle"). A guest gets 401 before any
 * data is touched; the owner is always the session's user, never the client; an id that is not an id
 * is a 404 like another user's; every answer is `private, no-store`. Nothing about cards is ever read
 * or returned: the shopper is sent to the gateway's hosted page.
 */
export function createTopupHandlers({ resolveSession, topups }: TopupHandlerDeps) {
  const topupId = (event: H3Event) => {
    const id = idSchema.safeParse(getRouterParam(event, "id"));
    if (!id.success) throw new DomainError(404, "Not Found", "topup_not_found");
    return id.data;
  };
  const user = async (event: H3Event) => {
    setResponseHeader(event, "cache-control", "private, no-store");
    return authorizeUser(await resolveSession(event));
  };

  return {
    create: defineEventHandler(async (event): Promise<TopupCreatedResponse> => {
      const { userId } = await user(event);
      const created = await topups.create(userId, await parseBody(event, topupCreateSchema));
      setResponseStatus(event, 201);
      return created;
    }),
    continuePayment: defineEventHandler(async (event): Promise<TopupRedirectResponse> => {
      const { userId } = await user(event);
      return topups.continuePayment(userId, topupId(event));
    }),
    result: defineEventHandler(async (event): Promise<TopupResultResponse> => {
      const { userId } = await user(event);
      return topups.result(userId, topupId(event));
    }),
  };
}
