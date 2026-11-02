import { parseFieldKeys, type FieldKeys } from "./field-encryption";

let cached: { signature: string; keys: FieldKeys } | undefined;

/**
 * The refund-destination encryption keys from runtime configuration, parsed once. A malformed key throws a
 * `FieldEncryptionError` that names no value (startup validation reports the same problem by key).
 */
export function useRefundDestinationKeys(): FieldKeys {
  const config = useRuntimeConfig();
  const signature = `${config.refundDestinationEncryptionKey}|${config.refundDestinationEncryptionKeyVersion}|${config.refundDestinationPreviousKeys}`;
  if (cached?.signature !== signature) {
    cached = { signature, keys: parseFieldKeys({ key: config.refundDestinationEncryptionKey, version: config.refundDestinationEncryptionKeyVersion, previousKeys: config.refundDestinationPreviousKeys }) };
  }
  return cached.keys;
}
