// @vitest-environment node
import webpush from "web-push";
import { describe, expect, it } from "vitest";
import { ATTENTION_TYPES } from "../../../shared/constants/notification-catalog";
import { classifyPushAnswer, isAppleEndpoint, parseRetryAfter, pushTopicFor } from "../../../server/notifications/push/channel";
import { resolvePushConfig } from "../../../server/notifications/push/config";

const keys = webpush.generateVAPIDKeys();
const good = { NUXT_VAPID_PUBLIC_KEY: keys.publicKey, NUXT_VAPID_PRIVATE_KEY: keys.privateKey, NUXT_VAPID_SUBJECT: "mailto:ops@shop.example.ir" };

describe("push configuration", () => {
  it("is operational with a matching key pair and a mailto or https subject", () => {
    expect(resolvePushConfig(good)).toMatchObject({ state: "operational", errors: [] });
    expect(resolvePushConfig({ ...good, NUXT_VAPID_SUBJECT: "https://shop.example.ir" }).state).toBe("operational");
  });

  it("is simply not configured when nothing is set, without errors", () => {
    expect(resolvePushConfig({})).toMatchObject({ state: "not_configured", errors: [] });
  });

  it("is not configured, naming the key but never its value, for missing or invalid values", () => {
    const other = webpush.generateVAPIDKeys();
    for (const env of [
      { ...good, NUXT_VAPID_PRIVATE_KEY: "" },
      { ...good, NUXT_VAPID_PUBLIC_KEY: "short" },
      { ...good, NUXT_VAPID_PRIVATE_KEY: other.privateKey },
      { ...good, NUXT_VAPID_SUBJECT: "ops@shop.example.ir" },
      { ...good, NUXT_VAPID_SUBJECT: "http://shop.example.ir" },
    ]) {
      const config = resolvePushConfig(env);
      expect(config.state).toBe("not_configured");
      expect(config.errors.length).toBeGreaterThan(0);
      for (const message of config.errors) expect(message).not.toContain(keys.privateKey);
    }
  });

  it("is disabled by the kill switch", () => {
    expect(resolvePushConfig({ ...good, NUXT_ADMIN_CHANNEL_PUSH_ENABLED: "false" }).state).toBe("disabled");
    expect(resolvePushConfig({ ...good, NUXT_ADMIN_CHANNEL_PUSH_ENABLED: "true" }).state).toBe("operational");
  });
});

describe("push answers", () => {
  const answer = (status: number, retryAfter: string | null = null) => classifyPushAnswer({ kind: "answer", status, retryAfter });
  it("maps each status as the spec says", () => {
    expect(answer(201)).toEqual({ ok: true });
    expect(answer(404)).toEqual({ ok: false, permanent: true, category: "recipient_rejected" });
    expect(answer(410)).toEqual({ ok: false, permanent: true, category: "recipient_rejected" });
    expect(answer(429, "120")).toEqual({ ok: false, permanent: false, category: "rate_limited", retryAfterSeconds: 120 });
    expect(answer(429)).toEqual({ ok: false, permanent: false, category: "rate_limited" });
    expect(answer(401)).toMatchObject({ permanent: true, category: "credential_failure" });
    expect(answer(403)).toMatchObject({ permanent: true, category: "credential_failure" });
    expect(answer(400)).toMatchObject({ permanent: true, category: "push_rejected" });
    expect(answer(413)).toMatchObject({ permanent: true, category: "push_rejected" });
    expect(answer(502)).toMatchObject({ permanent: false, category: "provider_unavailable" });
    expect(classifyPushAnswer({ kind: "network_error" })).toMatchObject({ permanent: false, category: "network_error" });
  });

  it("reads Retry-After as seconds or an HTTP date", () => {
    expect(parseRetryAfter("30")).toBe(30);
    expect(parseRetryAfter(new Date(Date.now() + 90_000).toUTCString(), Date.now())).toBeGreaterThan(80);
    expect(parseRetryAfter("soon")).toBeUndefined();
    expect(parseRetryAfter(null)).toBeUndefined();
  });
});

describe("push topic and Apple detection", () => {
  it("gives every attention type a distinct URL-safe topic of at most 32 characters", () => {
    const topics = Object.keys(ATTENTION_TYPES).map(pushTopicFor);
    for (const topic of topics) expect(topic).toMatch(/^[A-Za-z0-9_-]{1,32}$/);
    expect(new Set(topics).size).toBe(topics.length);
  });

  it("marks only web.push.apple.com endpoints", () => {
    expect(isAppleEndpoint("https://web.push.apple.com/QAbc")).toBe(true);
    expect(isAppleEndpoint("https://fcm.googleapis.com/fcm/send/x")).toBe(false);
    expect(isAppleEndpoint("https://evil.example/web.push.apple.com")).toBe(false);
    expect(isAppleEndpoint("not a url")).toBe(false);
  });
});
