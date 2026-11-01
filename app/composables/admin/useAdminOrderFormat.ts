import { formatDate, formatDateTime } from "~~/shared/utils/format-date";
import { formatPhoneForDisplay, toLocaleDigits } from "~~/shared/utils/locale-digits";
import { localizedPath } from "~~/shared/utils/locale-path";
import { formatToman } from "~~/shared/utils/mega-menu";

/** Locale-aware formatting for the admin order pages: digits, money, business-time dates and local phone forms. */
export function useAdminOrderFormat() {
  const { t, te, locale } = useI18n();
  const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
  return {
    t,
    te,
    locale,
    digits,
    num: (value: number | string) => toLocaleDigits(String(value), digits.value),
    /** At most one decimal, in locale digits and decimal separator. */
    decimal: (value: number) => {
      const text = toLocaleDigits(new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(value), digits.value);
      return digits.value === "fa" ? text.replace(".", "٫") : text;
    },
    money: (amount: number) => t("admin.orders.amount", { amount: formatToman(amount, digits.value) }),
    date: (iso: string) => formatDate(iso, digits.value),
    dateTime: (iso: string) => formatDateTime(iso, digits.value),
    phone: (e164: string) => formatPhoneForDisplay(e164, digits.value),
    localePath: (path: string) => localizedPath(path, digits.value),
  };
}
