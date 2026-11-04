import { emptyEnglishSlotWarnings, kavenegarSettingsFromConfig } from "../notifications/kavenegar";
import { allowMockSmsInProduction, effectiveSmsProvider, MOCK_SMS_PRODUCTION_WARNING, smsStartupWarning } from "../notifications/providers";
import { allowMockPaymentInProduction, effectivePaymentProvider, MOCK_PAYMENT_PRODUCTION_WARNING } from "../payments/config";
import { formatIssues, validateRuntimeConfig } from "../utils/runtime-config-schema";

// Fail fast on unsafe or missing production configuration (ADR-0014). Outside production the same
// problems are reported as a warning so local development with a partial .env keeps working.
export default defineNitroPlugin(() => {
  const config = useRuntimeConfig();
  const sms = smsStartupWarning(effectiveSmsProvider(config.sms.provider, config.appEnv), config.appEnv);
  if (sms) console.warn(`[config] ${sms}`);
  if (config.appEnv === "production" && effectiveSmsProvider(config.sms.provider, config.appEnv) === "mock" && allowMockSmsInProduction(config.sms.allowMockInProduction)) {
    console.warn(`[config] ${MOCK_SMS_PRODUCTION_WARNING}`);
  }
  if (effectiveSmsProvider(config.sms.provider, config.appEnv) === "kavenegar") {
    for (const warning of emptyEnglishSlotWarnings(kavenegarSettingsFromConfig(config).templates)) console.warn(`[config] ${warning}`);
  }
  if (config.appEnv === "production" && effectivePaymentProvider(config.payment.provider, config.appEnv) === "mock" && allowMockPaymentInProduction(config.payment.allowMockInProduction)) {
    console.warn(`[config] ${MOCK_PAYMENT_PRODUCTION_WARNING}`);
  }
  const issues = validateRuntimeConfig(config);
  if (issues.length === 0) return;

  const report = `Invalid runtime configuration:\n${formatIssues(issues)}`;
  if (config.appEnv === "production") {
    throw new Error(report);
  }
  console.warn(`[config] ${report}`);
});
