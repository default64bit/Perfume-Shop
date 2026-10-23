export type SignInIntentKind = "favorite" | "review" | "checkout" | "account";

/** A guest-gated action carried through sign-in and executed once afterwards. */
export interface SignInIntent {
  kind: SignInIntentKind;
  payload: unknown;
  returnPath: string;
  /** Milliseconds since the epoch, set when the intent is stored. */
  createdAt: number;
}

export const INTENT_TTL_MS = 30 * 60 * 1000;
export const INTENT_STORAGE_KEY = "sign-in-intent";

const KINDS: readonly string[] = ["favorite", "review", "checkout", "account"];

export const isIntentStale = (intent: Pick<SignInIntent, "createdAt">, now: number): boolean =>
  now - intent.createdAt >= INTENT_TTL_MS;

/** Reads an intent mirrored in sessionStorage; anything malformed or stale is discarded. */
export function parseStoredIntent(raw: string | null | undefined, now: number): SignInIntent | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<SignInIntent> | null;
    if (
      !value ||
      typeof value !== "object" ||
      typeof value.kind !== "string" ||
      !KINDS.includes(value.kind) ||
      typeof value.returnPath !== "string" ||
      typeof value.createdAt !== "number"
    ) {
      return null;
    }
    const intent = value as SignInIntent;
    return isIntentStale(intent, now) ? null : intent;
  } catch {
    return null;
  }
}
