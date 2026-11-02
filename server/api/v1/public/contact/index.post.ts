import { contactMessageSubmitSchema } from "../../../../../shared/schemas/contact-message";
import { submitContactMessage } from "../../../../services/contact-messages.service";
import { hashIp } from "../../../../utils/ip-hash";
import { requestLogger } from "../../../../utils/logger";
import { parseBody } from "../../../../utils/parse-body";
import { resolveAuthSession } from "../../../../utils/auth-session";

// Send a Contact message: public (a guest or a signed-in shopper), origin-guarded by the API CSRF rule. Never log
// the body: it holds a name, a phone and free text.
export default defineEventHandler(async (event) => {
  const input = await parseBody(event, contactMessageSubmitSchema);
  const config = useRuntimeConfig(event);
  const ip = getRequestIP(event, { xForwardedFor: true }) ?? "unknown";
  const session = await resolveAuthSession(event);
  const log = requestLogger(event);
  try {
    const result = await submitContactMessage({ db: useDb(), now: () => new Date(), secret: config.ipHashSecret }, input, { ipHash: hashIp(ip, config.ipHashSecret), userId: session?.userId ?? null });
    log.info("contact_message", { outcome: "accepted" });
    return result;
  } catch (error) {
    log.info("contact_message", { outcome: (error as { data?: { code?: string } }).data?.code ?? "internal_error" });
    throw error;
  }
});
