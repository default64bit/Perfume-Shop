import { normalizeDigits } from "./phone";

export const TRACKING_CODE_MAX = 50;

export type TrackingCodeResult = { ok: true; code: string | null } | { ok: false; error: "invalid_tracking_code" };

/**
 * The admin-typed postal tracking code (orders spec "Manual delivery fulfillment and postal tracking"):
 * trimmed, Persian and Arabic-Indic digits turned into ASCII, then 1 to 50 letters, digits or hyphens.
 * Blank means no code (`code: null`). Shared by the dialogs' inline check and the server.
 */
export function parseTrackingCode(raw: string): TrackingCodeResult {
  const code = normalizeDigits(raw.trim());
  if (code === "") return { ok: true, code: null };
  return /^[A-Za-z0-9-]{1,50}$/.test(code) ? { ok: true, code } : { ok: false, error: "invalid_tracking_code" };
}
