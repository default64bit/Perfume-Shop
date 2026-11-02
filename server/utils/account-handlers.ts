import { createAccountHandlers } from "../services/account.handlers";
import { getAccount, updateAccountNames } from "../services/account.service";
import { resolveAuthSession } from "./auth-session";
import { useDb } from "./db";

/** The production wiring of the account handlers: real session resolution and database. */
export const accountHandlers = createAccountHandlers({
  resolveSession: resolveAuthSession,
  account: {
    get: (userId) => getAccount({ db: useDb(), userId }),
    updateNames: (userId, input) => updateAccountNames({ db: useDb(), userId, ...input }),
  },
});
