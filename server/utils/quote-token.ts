import { createHash, randomBytes } from "node:crypto";

/** An opaque checkout quote token: 32 random bytes, URL-safe. Only its hash is stored. */
export const newQuoteToken = (): string => randomBytes(32).toString("base64url");

export const hashQuoteToken = (token: string): string => createHash("sha256").update(token).digest("hex");

/** A stable hash of the inputs a quote is bound to: key order never changes the result. */
export function fingerprintOf(parts: unknown): string {
  return createHash("sha256").update(stableJson(parts)).digest("hex");
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}
