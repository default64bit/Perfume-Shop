import type { SignInIntent, SignInIntentKind } from "~~/shared/utils/sign-in-intent";

export type IntentHandler = (intent: SignInIntent) => void | Promise<void>;
export type IntentOutcome =
  | { status: "none" }
  | { status: "executed" }
  | { status: "dropped"; reason: "stale" | "unhandled" | "failed" };

interface IntentSource {
  consumeIntent(): { intent: SignInIntent | null; stale: boolean };
}

/**
 * Runs the pending sign-in intent exactly once. The intent is taken (and cleared) before its handler
 * runs, so a second call, a re-render or a failing handler can never execute it again. Each feature
 * registers one handler per kind.
 */
export function createIntentRunner() {
  const handlers = new Map<SignInIntentKind, IntentHandler>();
  return {
    register(kind: SignInIntentKind, handler: IntentHandler) {
      handlers.set(kind, handler);
      return () => {
        if (handlers.get(kind) === handler) handlers.delete(kind);
      };
    },
    async run(source: IntentSource): Promise<IntentOutcome> {
      const { intent, stale } = source.consumeIntent();
      if (stale) return { status: "dropped", reason: "stale" };
      if (!intent) return { status: "none" };
      const handler = handlers.get(intent.kind);
      if (!handler) return { status: "dropped", reason: "unhandled" };
      try {
        await handler(intent);
        return { status: "executed" };
      } catch {
        return { status: "dropped", reason: "failed" };
      }
    },
  };
}

/** The app-wide runner that features register their handlers on. */
export const signInIntents = createIntentRunner();
