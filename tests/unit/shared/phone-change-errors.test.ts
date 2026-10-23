// @vitest-environment node
import { describe, expect, it } from "vitest";
import { classifyPhoneChangeRequestError, classifyPhoneChangeVerifyError } from "~~/shared/utils/phone-change-errors";

// The shape of an ofetch error carrying the standard API body.
const api = (statusCode: number, code: string, extra: Record<string, unknown> = {}) => ({ statusCode, data: { data: { code, ...extra } } });
const network = new Error("offline");

describe("classifyPhoneChangeRequestError", () => {
  it.each([
    [api(400, "validation_failed", { fieldErrors: { phone: ["current_phone"] } }), "current"],
    [api(400, "validation_failed", { fieldErrors: { phone: ["invalid_phone"] } }), "invalid"],
    [api(429, "otp_resend_too_soon", { retryAfter: 12 }), "resend_sync"],
    [api(429, "otp_rate_limited", { retryAfter: 600 }), "rate_limited"],
    [api(503, "sms_unavailable"), "sms_unavailable"],
    [api(401, "unauthenticated"), "unauthenticated"],
    [api(500, "internal_error"), "generic"],
    [api(403, "csrf_rejected"), "generic"],
    [network, "network"],
  ])("maps %j to %s", (error, expected) => {
    expect(classifyPhoneChangeRequestError(error)).toBe(expected);
  });

  it("only treats the phone field's current_phone as the current-number state", () => {
    expect(classifyPhoneChangeRequestError(api(400, "validation_failed", { fieldErrors: { locale: ["current_phone"] } }))).toBe("invalid");
    expect(classifyPhoneChangeRequestError(api(400, "validation_failed"))).toBe("invalid");
  });
});

describe("classifyPhoneChangeVerifyError", () => {
  it.each([
    [api(422, "otp_incorrect"), "incorrect"],
    [api(422, "otp_expired"), "expired"],
    [api(422, "otp_attempts_exceeded"), "attempts"],
    [api(409, "phone_in_use"), "in_use"],
    [api(400, "validation_failed", { fieldErrors: { phone: ["current_phone"] } }), "current"],
    [api(401, "unauthenticated"), "unauthenticated"],
    [api(500, "internal_error"), "generic"],
    [network, "network"],
  ])("maps %j to %s", (error, expected) => {
    expect(classifyPhoneChangeVerifyError(error)).toBe(expected);
  });
});
