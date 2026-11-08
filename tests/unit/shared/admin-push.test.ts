import { describe, expect, it } from "vitest";
import { decidePushHereState, isAdminWorkerScope, otherAdminScope, scopePath, shouldShowPushBanner, urlBase64ToBytes, type PushFacts } from "../../../shared/utils/admin-push";

const base: PushFacts = { availability: "operational", vapidPublicKey: "key", iosNotInstalled: false, supported: true, permission: "default", subscribed: false };

describe("decidePushHereState", () => {
  it("is hidden while push is not configured, disabled, keyless or not loaded", () => {
    expect(decidePushHereState({ ...base, availability: "not_configured" })).toBe("hidden");
    expect(decidePushHereState({ ...base, availability: "disabled" })).toBe("hidden");
    expect(decidePushHereState({ ...base, availability: undefined })).toBe("hidden");
    expect(decidePushHereState({ ...base, vapidPublicKey: undefined })).toBe("hidden");
  });
  it("explains iOS not installed before unsupported", () => {
    expect(decidePushHereState({ ...base, iosNotInstalled: true, supported: false })).toBe("ios-not-installed");
  });
  it("reports unsupported, denied, off and on", () => {
    expect(decidePushHereState({ ...base, supported: false })).toBe("unsupported");
    expect(decidePushHereState({ ...base, permission: "denied" })).toBe("denied");
    expect(decidePushHereState(base)).toBe("off");
    expect(decidePushHereState({ ...base, permission: "granted", subscribed: true })).toBe("on");
    expect(decidePushHereState({ ...base, permission: "granted", subscribed: false })).toBe("off");
  });
  it("keeps the controls while degraded", () => {
    expect(decidePushHereState({ ...base, availability: "degraded" })).toBe("off");
  });
});

describe("shouldShowPushBanner", () => {
  const show = (over: Partial<PushFacts & { dismissed: boolean }> = {}) => shouldShowPushBanner({ ...base, dismissed: false, ...over });
  it("shows only for operational, supported, permission default, not subscribed, not dismissed", () => {
    expect(show()).toBe(true);
    expect(show({ availability: "degraded" })).toBe(false);
    expect(show({ availability: "not_configured" })).toBe(false);
    expect(show({ supported: false })).toBe(false);
    expect(show({ iosNotInstalled: true })).toBe(false);
    expect(show({ permission: "granted" })).toBe(false);
    expect(show({ permission: "denied" })).toBe(false);
    expect(show({ subscribed: true })).toBe(false);
    expect(show({ dismissed: true })).toBe(false);
  });
});

describe("scopes and keys", () => {
  it("names the other locale's worker scope", () => {
    expect(otherAdminScope("fa")).toBe("/en/admin");
    expect(otherAdminScope("en")).toBe("/admin");
  });
  it("recognises admin worker scopes only", () => {
    expect(isAdminWorkerScope("https://x.test/admin")).toBe(true);
    expect(isAdminWorkerScope("https://x.test/en/admin/")).toBe(true);
    expect(isAdminWorkerScope("https://x.test/")).toBe(false);
    expect(scopePath("https://x.test/en/admin/")).toBe("/en/admin");
  });
  it("decodes a URL-safe VAPID key", () => {
    expect([...urlBase64ToBytes("AQID_w")]).toEqual([1, 2, 3, 255]);
  });
});
