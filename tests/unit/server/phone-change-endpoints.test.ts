// @vitest-environment node
import { createApp, createRouter, toWebHandler } from "h3";
import { describe, expect, it, vi } from "vitest";
import apiErrorHandler from "../../../server/error-handler";
import { createPhoneChangeHandlers } from "../../../server/services/phone-change.handlers";
import type { ResolvedSession } from "../../../server/services/session.service";
import { DomainError } from "../../../server/utils/domain-errors";

const U = "0190a000-0000-7000-8000-000000000001";
const session = (over: Partial<ResolvedSession> = {}): ResolvedSession => ({
  sessionId: "session-1",
  userId: U,
  isAdmin: false,
  isSuper: false,
  permissions: [],
  givenName: null,
  familyName: null,
  ...over,
});

function setup(resolved: ResolvedSession | null = session()) {
  const phoneChange = {
    request: vi.fn(async (_input: { userId: string; phone: string; locale: string; ip: string }) => ({ phone: "+989121112233", expiresIn: 120, resendIn: 30 })),
    verify: vi.fn(async (input: { phone: string }) => ({ phone: input.phone })),
  };
  const log = vi.fn();
  const handlers = createPhoneChangeHandlers({ resolveSession: async () => resolved, phoneChange, log });
  const app = createApp({ onError: async (error, event) => void (await apiErrorHandler(error, event)) });
  const router = createRouter();
  router.post("/api/v1/me/phone-change/request", handlers.request);
  router.post("/api/v1/me/phone-change/verify", handlers.verify);
  app.use(router);
  const web = toWebHandler(app);
  const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
    web(new Request(`http://x${path}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) }));
  return { phoneChange, log, post };
}

const REQUEST = "/api/v1/me/phone-change/request";
const VERIFY = "/api/v1/me/phone-change/verify";

describe("phone-change endpoints", () => {
  it.each([[REQUEST, { phone: "0912 111 2233", locale: "fa" }], [VERIFY, { phone: "09121112233", code: "12345" }]])("answer a guest %s with 401 and touch no data", async (path, body) => {
    const { phoneChange, post } = setup(null);
    const res = await post(path, body);
    expect(res.status).toBe(401);
    expect((await res.json()).data.code).toBe("unauthenticated");
    expect(phoneChange.request).not.toHaveBeenCalled();
    expect(phoneChange.verify).not.toHaveBeenCalled();
  });

  it("is private and uncacheable on success and on failure", async () => {
    const { post } = setup();
    expect((await post(REQUEST, { phone: "09121112233", locale: "en" })).headers.get("cache-control")).toBe("private, no-store");
    expect((await post(REQUEST, { phone: "nope", locale: "en" })).headers.get("cache-control")).toBe("private, no-store");
    const guest = setup(null);
    expect((await guest.post(VERIFY, { phone: "09121112233", code: "12345" })).headers.get("cache-control")).toBe("private, no-store");
  });

  it("acts for the session's user only, with the phone canonicalized and the caller's IP", async () => {
    const { phoneChange, post } = setup();
    const res = await post(REQUEST, { phone: "۰۹۱۲ ۱۱۱ ۲۲۳۳", locale: "fa", userId: "someone-else" }, { "x-forwarded-for": "203.0.113.9" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ phone: "+989121112233", expiresIn: 120, resendIn: 30 });
    expect(phoneChange.request).toHaveBeenCalledWith({ userId: U, phone: "+989121112233", locale: "fa", ip: "203.0.113.9" });
  });

  it("verifies with the session's own id so only the other sessions are revoked", async () => {
    const { phoneChange, post } = setup();
    const res = await post(VERIFY, { phone: "+98 912 111 2233", code: "۱۲۳۴۵" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ phone: "+989121112233" });
    expect(phoneChange.verify).toHaveBeenCalledWith(expect.objectContaining({ userId: U, sessionId: "session-1", phone: "+989121112233", code: "12345" }));
  });

  it.each([
    [REQUEST, { phone: "02112345678", locale: "fa" }],
    [REQUEST, { phone: "09121112233", locale: "de" }],
    [REQUEST, { phone: "09121112233" }],
    [VERIFY, { phone: "09121112233", code: "1234" }],
    [VERIFY, { phone: "09121112233", code: "123456" }],
    [VERIFY, { phone: "bad", code: "12345" }],
  ])("rejects invalid input on %s with 400 validation_failed and calls nothing", async (path, body) => {
    const { phoneChange, post } = setup();
    const res = await post(path, body);
    expect(res.status).toBe(400);
    expect((await res.json()).data.code).toBe("validation_failed");
    expect(phoneChange.request).not.toHaveBeenCalled();
    expect(phoneChange.verify).not.toHaveBeenCalled();
  });

  it("translates domain errors into the standard body, keeping retryAfter", async () => {
    const { phoneChange, post } = setup();
    phoneChange.request.mockRejectedValueOnce(new DomainError(429, "Too Many Requests", "otp_rate_limited", { retryAfter: 600 }));
    const res = await post(REQUEST, { phone: "09121112233", locale: "fa" });
    expect(res.status).toBe(429);
    expect((await res.json()).data).toEqual({ code: "otp_rate_limited", retryAfter: 600 });
    phoneChange.verify.mockRejectedValueOnce(new DomainError(409, "Conflict", "phone_in_use"));
    const conflict = await post(VERIFY, { phone: "09121112233", code: "12345" });
    expect(conflict.status).toBe(409);
    expect((await conflict.json()).data.code).toBe("phone_in_use");
  });

  it("logs only the event and the outcome code, never the phone or the code", async () => {
    const { phoneChange, log, post } = setup();
    await post(REQUEST, { phone: "09121112233", locale: "fa" });
    phoneChange.verify.mockRejectedValueOnce(new DomainError(422, "Unprocessable Entity", "otp_incorrect"));
    await post(VERIFY, { phone: "09121112233", code: "12345" });
    expect(log.mock.calls.map((call) => [call[1], call[2]])).toEqual([
      ["phone_change_request", "sent"],
      ["phone_change_verify", "otp_incorrect"],
    ]);
    expect(JSON.stringify(log.mock.calls.map((call) => call.slice(1)))).not.toMatch(/0912|12345/);
  });
});
