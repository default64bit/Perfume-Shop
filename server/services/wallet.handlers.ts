import { defineEventHandler, getQuery, setResponseHeader, type H3Event } from "h3";
import { walletTransactionsQuerySchema, type WalletResponse, type WalletTransactionsResponse } from "../../shared/schemas/wallet";
import { validationFailed } from "../utils/domain-errors";
import { authorizeUser } from "./authorization";
import type { ResolvedSession } from "./session.service";

export interface WalletHandlerDeps {
  resolveSession: (event: H3Event) => Promise<ResolvedSession | null>;
  wallet: {
    get: (userId: string) => Promise<WalletResponse>;
    transactions: (userId: string, cursor: string | undefined) => Promise<WalletTransactionsResponse>;
  };
}

/**
 * The shopper's wallet reads (wallet spec "API contract"). A guest gets 401 before anything is read;
 * the wallet is always the session user's own whatever the client sends (the only accepted input is
 * the history cursor); every answer is `private, no-store`.
 */
export function createWalletHandlers({ resolveSession, wallet }: WalletHandlerDeps) {
  const user = async (event: H3Event) => {
    setResponseHeader(event, "cache-control", "private, no-store");
    return authorizeUser(await resolveSession(event));
  };

  return {
    get: defineEventHandler(async (event): Promise<WalletResponse> => {
      const { userId } = await user(event);
      return wallet.get(userId);
    }),
    transactions: defineEventHandler(async (event): Promise<WalletTransactionsResponse> => {
      const { userId } = await user(event);
      const query = walletTransactionsQuerySchema.safeParse(getQuery(event));
      if (!query.success) throw validationFailed({ cursor: ["invalid"] });
      return wallet.transactions(userId, query.data.cursor);
    }),
  };
}
