import { z } from "zod";
import { toLocaleDigits, type DigitLocale } from "../utils/locale-digits";

/** The newest unresolved attention item the actor may see (read or not): the live inbox's change marker. */
export const navNewestSchema = z.object({ id: z.string().uuid(), createdAt: z.string() });
export type NavNewest = z.output<typeof navNewestSchema>;

/** The counts the actor may see; a queue key is present only when the actor holds that queue's permission. */
export const adminNavCountsSchema = z.object({
  /** The bell's count: every admin gets it. */
  inboxUnread: z.number().int().min(0),
  /** The newest unresolved item the actor may see, or null when there is none; it moves when new work arrives. */
  newest: navNewestSchema.nullable(),
  pendingReviews: z.number().int().min(0).optional(),
  ordersNeedingAction: z.number().int().min(0).optional(),
  pendingCancellationRequests: z.number().int().min(0).optional(),
  openReconciliationCases: z.number().int().min(0).optional(),
  /** Contact messages that are new and whose personal details have not been purged. */
  newContactMessages: z.number().int().min(0).optional(),
});
export type AdminNavCounts = z.output<typeof adminNavCountsSchema>;

export const NAV_COUNT_CAP = 99;

/** The badge text: the count in the locale's digits, "99+" above 99. Zero and missing counts have no badge (null). */
export function formatNavCount(count: number | undefined, locale: DigitLocale): string | null {
  if (!count || count < 1) return null;
  return toLocaleDigits(count > NAV_COUNT_CAP ? `${NAV_COUNT_CAP}+` : String(count), locale);
}
