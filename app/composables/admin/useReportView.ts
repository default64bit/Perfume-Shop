import type { RouteLocationRaw } from "vue-router";
import { waitingAge } from "~~/shared/utils/waiting-age";
import { useAdminCan } from "./useAdminCan";
import { useAdminOrderFormat } from "./useAdminOrderFormat";

/**
 * What every report's view needs: locale-aware figures, the admin's permissions and the drill-down links. A link is `null`
 * unless the admin can open its target page, so the label stays plain text (`.specs/admin-analytics/spec.md` "Reports permissions").
 */
export function useReportView() {
  const format = useAdminOrderFormat();
  const can = useAdminCan();
  const { t, te, num, money, decimal, locale, localePath } = format;
  const lang = computed<"fa" | "en">(() => (locale.value === "en" ? "en" : "fa"));
  const camel = (key: string) => key.replace(/_([a-z])/g, (_, letter: string) => letter.toUpperCase());
  return {
    ...format,
    can,
    lang,
    minus: (text: string) => text.replace(/^-/, "−"),
    signedMoney: (amount: number) => money(amount).replace(/^-/, "−"),
    percent: (value: number | null) => (value === null ? "—" : t("admin.reports.percent", { n: decimal(value) })),
    /** The perfume's name in the language of the page, falling back to the other one. */
    perfumeName: (perfume: { nameFa: string | null; nameEn: string | null }) => (lang.value === "fa" ? (perfume.nameFa ?? perfume.nameEn) : (perfume.nameEn ?? perfume.nameFa)) ?? "—",
    /** "3 d", "5 h" or "12 min" since the moment. */
    age: (iso: string) => {
      const { unit, n } = waitingAge(iso, new Date());
      return t(`admin.dashboard.needsAttention.age.${unit}`, { n: num(n) });
    },
    cancellationReason: (reason: string) => {
      const key = `profile.orders.dialog.cancellationForm.reasons.${camel(reason)}`;
      return te(key) ? t(key) : reason;
    },
    /** A link to an admin page when the admin holds `permission`. */
    adminLink: (permission: Parameters<typeof can>[0], path: string, query: Record<string, string> = {}): RouteLocationRaw | null => (can(permission) ? { path: localePath(path), query } : null),
  };
}
