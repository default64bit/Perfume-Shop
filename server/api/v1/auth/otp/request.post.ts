import { randomInt } from "node:crypto";
import { otpRequestSchema } from "../../../../../shared/schemas/auth";
import { requestOtp } from "../../../../services/auth.service";
import { exposeTestCode } from "../../../../utils/auth-config";
import { hashIp } from "../../../../utils/ip-hash";
import { requestLogger } from "../../../../utils/logger";
import { useSmsProvider } from "../../../../utils/sms";

// Thin route: validate, delegate to the service, translate errors (ADR-0005). Never log the body.
export default defineEventHandler(async (event) => {
  const parsed = otpRequestSchema.safeParse(await readBody(event));
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const field = String(issue.path[0] ?? "body");
      (fieldErrors[field] ??= []).push(issue.message);
    }
    throw createError({
      statusCode: 400,
      statusMessage: "Bad Request",
      data: { code: "validation_failed", fieldErrors },
    });
  }

  const config = useRuntimeConfig(event);
  const ip = getRequestIP(event, { xForwardedFor: true }) ?? "unknown";
  const log = requestLogger(event);

  try {
    const result = await requestOtp(
      { phone: parsed.data.phone, locale: parsed.data.locale, ipHash: hashIp(ip, config.ipHashSecret) },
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
    const code = (error as { data?: { code?: string } }).data?.code ?? "internal_error";
    log.info("otp_request", { outcome: code });
    throw error;
  }
});
