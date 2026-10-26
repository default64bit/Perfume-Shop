import { defineEventHandler, setResponseHeader, type H3Event } from "h3";
import { accountUpdateSchema, type AccountResponse, type AccountUpdateInput } from "../../shared/schemas/account";
import { parseBody } from "../utils/parse-body";
import { authorizeUser } from "./authorization";
import type { ResolvedSession } from "./session.service";

export interface AccountHandlerDeps {
  resolveSession: (event: H3Event) => Promise<ResolvedSession | null>;
  account: {
    get: (userId: string) => Promise<AccountResponse>;
    updateNames: (userId: string, input: AccountUpdateInput) => Promise<AccountResponse>;
  };
}

/**
 * The signed-in user's account endpoints (profile spec "API contract"). The user is always the
 * session's own, never read from the client; a guest gets 401 before any data is touched; every
 * answer is `private, no-store`. Origin CSRF for the PATCH is applied by the `/api/v1` middleware.
 */
export function createAccountHandlers({ resolveSession, account }: AccountHandlerDeps) {
  const user = async (event: H3Event) => {
    setResponseHeader(event, "cache-control", "private, no-store");
    return authorizeUser(await resolveSession(event));
  };

  return {
    get: defineEventHandler(async (event): Promise<AccountResponse> => {
      const { userId } = await user(event);
      return account.get(userId);
    }),
    update: defineEventHandler(async (event): Promise<AccountResponse> => {
      const { userId } = await user(event);
      return account.updateNames(userId, await parseBody(event, accountUpdateSchema));
    }),
  };
}
