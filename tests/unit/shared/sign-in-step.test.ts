// @vitest-environment node
import { describe, expect, it } from "vitest";
import { parseSavedStep } from "~~/shared/utils/sign-in-step";

const NOW = 1_000_000;
const saved = (over: Record<string, unknown> = {}) =>
  JSON.stringify({ phone: "+989125550123", expiresAt: NOW + 90_000, resendAt: NOW + 20_000, ...over });

describe("parseSavedStep", () => {
  it("resumes the code step with the remaining time inside the window", () => {
    expect(parseSavedStep(saved(), NOW)).toEqual({
      kind: "code",
      phone: "+989125550123",
      resendAt: NOW + 20_000,
      expiresAt: NOW + 90_000,
    });
  });

  it("shows the expired state after the window closed, keeping the number", () => {
    expect(parseSavedStep(saved({ expiresAt: NOW - 1 }), NOW)).toEqual({ kind: "expired", phone: "+989125550123" });
    expect(parseSavedStep(saved({ expiresAt: NOW }), NOW)).toEqual({ kind: "expired", phone: "+989125550123" });
  });

  it.each([null, "", "not json", "{}", JSON.stringify({ phone: 1 }), JSON.stringify({ phone: "+98", expiresAt: "x", resendAt: 1 })])(
    "ignores %j",
    (raw) => expect(parseSavedStep(raw, NOW)).toBeNull(),
  );
});
