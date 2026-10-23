import { randomInt } from "node:crypto";
import { createPhoneChangeHandlers } from "../services/phone-change.handlers";
import { requestPhoneChange, verifyPhoneChange } from "../services/phone-change.service";
import { exposeTestCode } from "./auth-config";
import { resolveAuthSession } from "./auth-session";
import { useDb } from "./db";
import { hashIp } from "./ip-hash";
import { requestLogger } from "./logger";
import { useSmsProvider } from "./sms";

/** The production wiring of the phone-change handlers: real session, database, SMS provider and clock. */
export const phoneChangeHandlers = createPhoneChangeHandlers({
  resolveSession: resolveAuthSession,
  phoneChange: {
    request: ({ ip, ...input }) => {
      const config = useRuntimeConfig();
      return requestPhoneChange(
        { ...input, ipHash: hashIp(ip, config.ipHashSecret) },
        {
          db: useDb(),
          sms: useSmsProvider(),
          now: () => new Date(),
          randomInt: (max) => randomInt(max),
          exposeTestCode: exposeTestCode(config.appEnv, config.sms.provider),
        },
      );
    },
    verify: (input) => verifyPhoneChange(input, { db: useDb(), now: () => new Date() }),
  },
  log: (event, name, outcome) => requestLogger(event).info(name, { outcome }),
});
