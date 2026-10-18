// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { ParsedApiError } from "~~/shared/utils/api-error-client";
import { classifyRequestError, classifyVerifyError } from "~~/shared/utils/sign-in-errors";

const err = (code: string | null, extra: Partial<ParsedApiError> = {}): ParsedApiError => ({
  code,
  retryAfter: null,
  status: code ? 422 : null,
  network: false,
  ...extra,
});

describe("classifyRequestError", () => {
  it.each([
    ["otp_resend_too_soon", "resend_sync"],
    ["otp_rate_limited", "rate_limited"],
    ["sms_unavailable", "sms_unavailable"],
    ["csrf_rejected", "generic"],
    ["validation_failed", "generic"],
    ["something_new", "generic"],
  ] as const)("%s -> %s", (code, state) => {
    expect(classifyRequestError(err(code))).toBe(state);
  });

  it("treats no response as a network failure", () => {
    expect(classifyRequestError(err(null, { network: true, status: null }))).toBe("network");
  });
});

describe("classifyVerifyError", () => {
  it.each([
    ["otp_incorrect", "incorrect"],
    ["otp_expired", "expired"],
    ["otp_attempts_exceeded", "attempts"],
    ["csrf_rejected", "generic"],
    ["unknown", "generic"],
  ] as const)("%s -> %s", (code, state) => {
    expect(classifyVerifyError(err(code))).toBe(state);
  });

  it("keeps a network failure distinct so the typed code stays", () => {
    expect(classifyVerifyError(err(null, { network: true, status: null }))).toBe("network");
  });
});
