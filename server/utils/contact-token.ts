import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// The Contact form's single-use token (shop-content spec "Contact messages"): `v1.<id>.<issuedAtMs>.<signature>`.
// The id is random and unique per token; the issued time is inside the signed value, so a visitor cannot make a
// token look older than it is. The server stores nothing when it issues a token: single use comes from the id being
// unique in `contact_messages`, and the id doubles as the idempotency key of the submit.

/** A token must be this old before it is accepted (a form filled in under three seconds is not a person). */
export const CONTACT_TOKEN_MIN_AGE_MS = 3_000;
/** And no older than this; the page then fetches a fresh one. */
export const CONTACT_TOKEN_MAX_AGE_MS = 2 * 60 * 60 * 1000;

const VERSION = "v1";

/** A key of its own, derived from the deployment secret, so a token signature can never be mistaken for the IP hash. */
const signature = (secret: string, id: string, issuedAtMs: number) =>
  createHmac("sha256", createHmac("sha256", secret).update("contact-form-token").digest()).update(`${id}.${issuedAtMs}`).digest("base64url");

export function issueContactToken(secret: string, now: Date): { token: string; tokenId: string; issuedAt: Date } {
  const tokenId = randomBytes(16).toString("base64url");
  const issuedAtMs = now.getTime();
  return { token: `${VERSION}.${tokenId}.${issuedAtMs}.${signature(secret, tokenId, issuedAtMs)}`, tokenId, issuedAt: new Date(issuedAtMs) };
}

/** The token's id and issue time when its signature is genuine; null for anything else (never says why). */
export function verifyContactToken(secret: string, token: string): { tokenId: string; issuedAt: Date } | null {
  const parts = token.split(".");
  if (parts.length !== 4 || parts[0] !== VERSION) return null;
  const [, tokenId, issued, given] = parts as [string, string, string, string];
  if (!/^[A-Za-z0-9_-]{16,64}$/.test(tokenId) || !/^\d{10,16}$/.test(issued)) return null;
  const expected = Buffer.from(signature(secret, tokenId, Number(issued)));
  const actual = Buffer.from(given);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  return { tokenId, issuedAt: new Date(Number(issued)) };
}
