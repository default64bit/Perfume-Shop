import { createWalletHandlers } from "../services/wallet.handlers";
import { getWallet, listWalletTransactions } from "../services/wallet.service";
import { resolveAuthSession } from "./auth-session";
import { useDb } from "./db";
import { maxRedirectsFor, usePaymentLimits } from "./payments";

/** The production wiring of the wallet read handlers: real session resolution, database and clock. */
export const walletHandlers = createWalletHandlers({
  resolveSession: resolveAuthSession,
  wallet: {
    get: (userId) => getWallet({ db: useDb(), userId, now: () => new Date(), topupLimits: usePaymentLimits(), maxRedirects: maxRedirectsFor }),
    transactions: (userId, cursor) => listWalletTransactions({ db: useDb(), userId, cursor }),
  },
});
