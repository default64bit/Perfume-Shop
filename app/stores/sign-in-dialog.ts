import { defineStore } from "pinia";
import {
  INTENT_STORAGE_KEY,
  isIntentStale,
  parseStoredIntent,
  type SignInIntent,
} from "~~/shared/utils/sign-in-intent";

export type SignInIntentInput = Omit<SignInIntent, "createdAt">;

function mirror(intent: SignInIntent | null) {
  if (!import.meta.client) return;
  try {
    if (intent) sessionStorage.setItem(INTENT_STORAGE_KEY, JSON.stringify(intent));
    else sessionStorage.removeItem(INTENT_STORAGE_KEY);
  } catch {
    // Storage can be unavailable (private mode); the in-memory intent still works.
  }
}

/**
 * Client-owned state only: whether the dialog is open and the pending sign-in intent. Remote data,
 * including the session, lives in Vue Query and is never copied here.
 */
export const useSignInDialogStore = defineStore("sign-in-dialog", {
  state: () => ({
    isOpen: false,
    intent: null as SignInIntent | null,
    restored: false,
  }),
  actions: {
    /** The pending intent unless it has expired (30 minutes). A method, not a getter: it reads the clock. */
    activeIntent(): SignInIntent | null {
      return this.intent && !isIntentStale(this.intent, Date.now()) ? this.intent : null;
    },
    /** Opens the dialog. Without an intent any earlier one is dropped, so a plain Login never runs it. */
    open(options: { intent?: SignInIntentInput } = {}) {
      this.isOpen = true;
      this.intent = options.intent ? { ...options.intent, createdAt: Date.now() } : null;
      mirror(this.intent);
    },
    /** Dismissing without signing in discards the intent; `signed-in` keeps it for its executor. */
    close(reason: "dismissed" | "signed-in" = "dismissed") {
      this.isOpen = false;
      if (reason === "dismissed") this.clearIntent();
    },
    /** Returns the pending intent once and clears it, or null when there is none or it expired. */
    takeIntent(): SignInIntent | null {
      const intent = this.activeIntent();
      this.clearIntent();
      return intent;
    },
    /** Takes the pending intent once and says whether one existed but had expired (so it can be explained). */
    consumeIntent(): { intent: SignInIntent | null; stale: boolean } {
      const pending = this.intent;
      this.clearIntent();
      if (!pending) return { intent: null, stale: false };
      return isIntentStale(pending, Date.now()) ? { intent: null, stale: true } : { intent: pending, stale: false };
    },
    clearIntent() {
      this.intent = null;
      mirror(null);
    },
    /** Client only: reload an intent that survived a `/sign-in` navigation or reload. */
    restore() {
      if (!import.meta.client || this.restored) return;
      this.restored = true;
      if (this.intent) return;
      try {
        this.intent = parseStoredIntent(sessionStorage.getItem(INTENT_STORAGE_KEY), Date.now());
      } catch {
        this.intent = null;
      }
      if (!this.intent) mirror(null);
    },
  },
});
