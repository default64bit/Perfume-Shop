import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

// Versioned AES-256-GCM field encryption (refunds spec "Encryption and reveal"). An envelope is
// `key version (1 byte) | nonce (12) | ciphertext | tag (16)`. The additional authenticated data names the row and
// its owner, so a ciphertext copied to another row or user does not decrypt. New writes use the current key; a
// previous key only decrypts. Messages never include a key, a value or an envelope.

const VERSION_BYTES = 1;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;

export interface FieldKeys {
  version: number;
  key: Buffer;
  /** Keys of earlier versions, for decrypting rows written before a rotation. */
  previous: ReadonlyMap<number, Buffer>;
}

export interface FieldKeyConfig {
  /** Base64 of exactly 32 bytes. */
  key: string;
  /** The current key's version, 1 to 255 (default 1). */
  version?: string | number;
  /** A comma-separated `version:base64` list of earlier keys. */
  previousKeys?: string;
}

export class FieldEncryptionError extends Error {}

function parseKey(value: string): Buffer {
  const trimmed = value.trim();
  const decoded = /^[A-Za-z0-9+/]+={0,2}$/.test(trimmed) ? Buffer.from(trimmed, "base64") : null;
  if (!decoded || decoded.length !== 32) throw new FieldEncryptionError("an encryption key must be base64 that decodes to exactly 32 bytes");
  return decoded;
}

function parseVersion(value: string | number | undefined): number {
  if (value === undefined || value === "") return 1;
  const version = typeof value === "number" ? value : /^\d+$/.test(value.trim()) ? Number(value.trim()) : Number.NaN;
  if (!Number.isInteger(version) || version < 1 || version > 255) throw new FieldEncryptionError("an encryption key version must be a whole number from 1 to 255");
  return version;
}

/** Parses the configured keys; throws a `FieldEncryptionError` (without any value) for anything missing or malformed. */
export function parseFieldKeys(config: FieldKeyConfig): FieldKeys {
  const version = parseVersion(config.version);
  const key = parseKey(config.key);
  const previous = new Map<number, Buffer>();
  for (const entry of (config.previousKeys ?? "").split(",").map((part) => part.trim()).filter(Boolean)) {
    const separator = entry.indexOf(":");
    if (separator < 1) throw new FieldEncryptionError("previous keys must be a comma-separated list of version:base64");
    const previousVersion = parseVersion(entry.slice(0, separator));
    if (previousVersion === version || previous.has(previousVersion)) throw new FieldEncryptionError("every previous key needs its own version, different from the current one");
    previous.set(previousVersion, parseKey(entry.slice(separator + 1)));
  }
  return { version, key, previous };
}

const aadBytes = (aad: { rowId: string; userId: string }) => Buffer.from(`${aad.rowId}|${aad.userId}`, "utf8");

export function encryptField(keys: FieldKeys, plaintext: string, aad: { rowId: string; userId: string }): Buffer {
  const nonce = randomBytes(NONCE_BYTES);
  const cipher = createCipheriv("aes-256-gcm", keys.key, nonce, { authTagLength: TAG_BYTES });
  cipher.setAAD(aadBytes(aad));
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return Buffer.concat([Buffer.from([keys.version]), nonce, ciphertext, cipher.getAuthTag()]);
}

export function decryptField(keys: FieldKeys, envelope: Buffer, aad: { rowId: string; userId: string }): string {
  if (envelope.length < VERSION_BYTES + NONCE_BYTES + TAG_BYTES) throw new FieldEncryptionError("the stored value is not a valid envelope");
  const version = envelope[0]!;
  const key = version === keys.version ? keys.key : keys.previous.get(version);
  if (!key) throw new FieldEncryptionError("no key is configured for this value's key version");
  const nonce = envelope.subarray(VERSION_BYTES, VERSION_BYTES + NONCE_BYTES);
  const tag = envelope.subarray(envelope.length - TAG_BYTES);
  const ciphertext = envelope.subarray(VERSION_BYTES + NONCE_BYTES, envelope.length - TAG_BYTES);
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, nonce, { authTagLength: TAG_BYTES });
    decipher.setAAD(aadBytes(aad));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  } catch {
    throw new FieldEncryptionError("the stored value could not be decrypted");
  }
}
