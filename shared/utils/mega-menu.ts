import { toLocaleDigits, type DigitLocale } from "./locale-digits";

export const MEGA_PANELS = ["brands", "notes", "popular"] as const;
export type MegaPanel = (typeof MEGA_PANELS)[number];

export type RailAction = { type: "move"; index: number } | { type: "enter" } | null;

/**
 * Keyboard handling for the rail with our own logical direction (Reka's handler ignores `dir`):
 * Up/Down move and activate, clamped at the ends; the inline-end arrow (Right in LTR, Left in RTL)
 * enters the panel; every other key, including the inline-start arrow, does nothing.
 */
export function railKeyAction(key: string, dir: "ltr" | "rtl", index: number): RailAction {
  const last = MEGA_PANELS.length - 1;
  if (key === "ArrowDown") return { type: "move", index: Math.min(index + 1, last) };
  if (key === "ArrowUp") return { type: "move", index: Math.max(index - 1, 0) };
  if (key === (dir === "rtl" ? "ArrowLeft" : "ArrowRight")) return { type: "enter" };
  return null;
}

/** Integer Toman with thousands separators in the locale's digits; the unit label is the caller's. */
export function formatToman(amount: number, locale: DigitLocale): string {
  const grouped = new Intl.NumberFormat("en-US", { useGrouping: true, maximumFractionDigits: 0 }).format(amount);
  return locale === "fa" ? toLocaleDigits(grouped, "fa").replaceAll(",", "٬") : grouped;
}
