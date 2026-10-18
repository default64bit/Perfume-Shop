import { resolveSmsProvider, type SmsProvider } from "../notifications/providers";
import { writeLog } from "./logger";

let provider: SmsProvider | undefined;

/** The configured SMS adapter, resolved once. Throws in production for the disabled/mock adapters. */
export function useSmsProvider(): SmsProvider {
  if (!provider) {
    const config = useRuntimeConfig();
    provider = resolveSmsProvider(config.sms.provider, config.appEnv, (line) => writeLog("info", "sms", line));
  }
  return provider;
}
