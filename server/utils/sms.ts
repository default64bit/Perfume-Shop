import { kavenegarSettingsFromConfig } from "../notifications/kavenegar";
import { allowMockSmsInProduction, resolveSmsProvider, type SmsProvider } from "../notifications/providers";
import { writeLog } from "./logger";

let provider: SmsProvider | undefined;

/** The configured SMS adapter, resolved once. Throws in production for the disabled/mock adapters unless the owner opt-in allows mock. */
export function useSmsProvider(): SmsProvider {
  if (!provider) {
    const config = useRuntimeConfig();
    provider = resolveSmsProvider(
      config.sms.provider,
      config.appEnv,
      ({ level, ...fields }) => writeLog(level === "error" ? "error" : "info", "sms", fields),
      { kavenegar: kavenegarSettingsFromConfig(config), allowMockInProduction: allowMockSmsInProduction(config.sms.allowMockInProduction) },
    );
  }
  return provider;
}
