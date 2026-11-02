// @vitest-environment node
import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decryptField, encryptField, parseFieldKeys } from "../../../server/utils/field-encryption";

// The refund-destination field encryption (refunds spec "Encryption and reveal"; matrix R7): a versioned AES-256-GCM
// envelope whose additional authenticated data binds the row and its owner.
const key = () => randomBytes(32).toString("base64");
const aad = { rowId: "0190a000-0000-7000-8000-000000000001", userId: "0190a000-0000-7000-8000-000000000002" };

describe("field encryption (R7)", () => {
  it("round-trips a value and writes the key version first, then a fresh nonce, the ciphertext and the tag", () => {
    const keys = parseFieldKeys({ key: key(), version: 3 });
    const envelope = encryptField(keys, '{"value":"6037991234567890"}', aad);
    expect(envelope[0]).toBe(3);
    expect(envelope.length).toBe(1 + 12 + '{"value":"6037991234567890"}'.length + 16);
    expect(decryptField(keys, envelope, aad)).toBe('{"value":"6037991234567890"}');
    expect(envelope.includes(Buffer.from("6037991234567890"))).toBe(false);
    expect(encryptField(keys, "same", aad).equals(encryptField(keys, "same", aad))).toBe(false);
  });

  it("fails on any tampering with the version, nonce, ciphertext or tag", () => {
    const keys = parseFieldKeys({ key: key(), version: 1 });
    const envelope = encryptField(keys, "secret value", aad);
    for (const index of [1, 13, envelope.length - 1]) {
      const copy = Buffer.from(envelope);
      copy[index] = copy[index]! ^ 0xff;
      expect(() => decryptField(keys, copy, aad)).toThrow();
    }
    expect(() => decryptField(keys, envelope.subarray(0, envelope.length - 1), aad)).toThrow();
    expect(() => decryptField(keys, Buffer.alloc(5), aad)).toThrow();
  });

  it("does not decrypt under another row or another user (wrong AAD)", () => {
    const keys = parseFieldKeys({ key: key(), version: 1 });
    const envelope = encryptField(keys, "secret value", aad);
    expect(() => decryptField(keys, envelope, { ...aad, rowId: "0190a000-0000-7000-8000-0000000000ff" })).toThrow();
    expect(() => decryptField(keys, envelope, { ...aad, userId: "0190a000-0000-7000-8000-0000000000ff" })).toThrow();
  });

  it("decrypts with a previous key by version while new writes use the current one", () => {
    const oldKey = key();
    const before = encryptField(parseFieldKeys({ key: oldKey, version: 1 }), "old value", aad);
    const rotated = parseFieldKeys({ key: key(), version: 2, previousKeys: `1:${oldKey}` });
    expect(decryptField(rotated, before, aad)).toBe("old value");
    expect(encryptField(rotated, "new value", aad)[0]).toBe(2);
    expect(() => decryptField(parseFieldKeys({ key: key(), version: 2 }), before, aad)).toThrow();
  });

  it("rejects a missing or malformed key, version or previous-key list, naming no value", () => {
    const bad = (input: Parameters<typeof parseFieldKeys>[0]) => expect(() => parseFieldKeys(input)).toThrow();
    bad({ key: "" });
    bad({ key: "not base64!!" });
    bad({ key: randomBytes(16).toString("base64") });
    bad({ key: key(), version: 0 });
    bad({ key: key(), version: 256 });
    bad({ key: key(), version: "x" });
    bad({ key: key(), version: 2, previousKeys: "1" });
    bad({ key: key(), version: 2, previousKeys: `1:${randomBytes(8).toString("base64")}` });
    bad({ key: key(), version: 2, previousKeys: `2:${key()}` });
    bad({ key: key(), version: 2, previousKeys: `1:${key()},1:${key()}` });
    const secret = key();
    try {
      parseFieldKeys({ key: secret, version: 2, previousKeys: `2:${secret}` });
    } catch (error) {
      expect(String(error)).not.toContain(secret);
    }
    expect(() => parseFieldKeys({ key: key() })).not.toThrow();
    expect(() => parseFieldKeys({ key: key(), version: "4", previousKeys: ` 1:${key()} , 2:${key()} ` })).not.toThrow();
  });
});
