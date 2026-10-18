import { randomInt } from "node:crypto";
import { otpRequestSchema } from "../../../../../shared/schemas/auth";
import { requestOtp } from "../../../../services/auth.service";
import { exposeTestCode } from "../../../../utils/auth-config";
import { hashIp } from "../../../../utils/ip-hash";
import { requestLogger } from "../../../../utils/logger";
import { parseBody } from "../../../../utils/parse-body";
import { useSmsProvider } from "../../../../utils/sms";

// Thin route: validate, delegate to the service, translate errors (ADR-0005). Never log the body.
export default defineEventHandler(async (event) => {
  const body = await parseBody(event, otpRequestSchema);

  const config = useRuntimeConfig(event);
  const ip = getRequestIP(event, { xForwardedFor: true }) ?? "unknown";
  const log = requestLogger(event);

  try {
    const result = await requestOtp(
      { phone: body.phone, locale: body.locale, ipHash: hashIp(ip, config.ipHashSecret) },
      {
        db: useDb(),
        sms: useSmsProvider(),
        now: () => new Date(),
        randomInt: (max) => randomInt(max),
        exposeTestCode: exposeTestCode(config.appEnv, config.sms.provider),
      },
    );
    log.info("otp_request", { outcome: "sent" });
    return result;
  } catch (error) {
    const outcome = (error as { data?: { code?: string } }).data?.code ?? "internal_error";
    log.info("otp_request", { outcome });
    throw error;
  }
});
