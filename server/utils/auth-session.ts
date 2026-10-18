import { createHash } from "node:crypto";
import type { H3Event } from "h3";
import { resolveSession, type ResolvedSession } from "../services/session.service";
import { useDb } from "./db";

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

/** Hash of the opaque session token in this request's cookie, or null. Never the token itself. */
export async function currentTokenHash(event: H3Event): Promise<string | null> {
  const session = (await getUserSession(event)) as { secure?: { token?: unknown } };
  const token = session.secure?.token;
  return typeof token === "string" && token.length > 0 ? hash(token) : null;
}

/**
 * The authenticated session of this request, judged against the database. Memoized per request so
 * SSR and handlers share one lookup (and one throttled activity write).
 */
export function resolveAuthSession(event: H3Event): Promise<ResolvedSession | null> {
  const context = event.context as { authSession?: Promise<ResolvedSession | null> };
  context.authSession ??= (async () => {
    const tokenHash = await currentTokenHash(event);
    return tokenHash ? resolveSession(tokenHash, { db: useDb(), now: () => new Date() }) : null;
  })();
  return context.authSession;
}
