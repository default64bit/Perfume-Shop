import { OTP_SMS_TEMPLATE, SMS_TEMPLATES, smsTemplateEnvName, type SmsTemplateConfigKey } from "../../shared/constants/notification-catalog";
import type { Locale } from "../../shared/constants/database-enums";

// The Kavenegar template table in docs/architecture/vps-bootstrap-checklist.md, generated from the catalog so the
// document cannot drift from the code. Kavenegar names use English letters only (no spaces or `_`); the texts use
// `%token`, `%token2`, `%token3` for `{1}`, `{2}`, `{3}`.

const pascal = (key: string) => key.charAt(0).toUpperCase() + key.slice(1);
export const kavenegarTemplateName = (key: SmsTemplateConfigKey, locale: Locale) => `peyda${pascal(key)}${pascal(locale)}`;
export const toKavenegarText = (copy: string) => copy.replace(/\{(\d)\}/g, (_, n: string) => (n === "1" ? "%token" : `%token${n}`));

export function smsTemplateRows(): string[] {
  const events = [OTP_SMS_TEMPLATE, ...Object.values(SMS_TEMPLATES)];
  return events.flatMap((event) =>
    (["fa", "en"] as const).map((locale) => `| \`${kavenegarTemplateName(event.configKey, locale)}\` | \`${smsTemplateEnvName(event.configKey, locale)}\` | ${toKavenegarText(event.copy[locale])} |`),
  );
}
