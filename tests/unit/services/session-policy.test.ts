// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  ADMIN_SESSION_POLICY,
  USER_SESSION_POLICY,
  absoluteExpiryOf,
  isSessionLive,
  shouldWriteActivity,
} from "../../../server/services/session-policy";

const T0 = new Date("2026-10-18T00:00:00Z");
const at = (seconds: number) => new Date(T0.getTime() + seconds * 1000);

describe("session policy", () => {
  it("uses 30 days idle / 90 days absolute for users and 30 minutes / 12 hours for admins", () => {
    expect(USER_SESSION_POLICY).toEqual({ idleSeconds: 2_592_000, absoluteSeconds: 7_776_000 });
    expect(ADMIN_SESSION_POLICY).toEqual({ idleSeconds: 1800, absoluteSeconds: 43_200 });
    expect(absoluteExpiryOf(T0, true)).toEqual(at(43_200));
    expect(absoluteExpiryOf(T0, false)).toEqual(at(7_776_000));
  });

  it("judges liveness by the account's current role", () => {
    const session = { createdAt: T0, lastSeenAt: T0, revokedAt: null };
    expect(isSessionLive(session, false, at(3600))).toBe(true);
    expect(isSessionLive(session, true, at(1799))).toBe(true);
    expect(isSessionLive(session, true, at(1801))).toBe(false);
    expect(isSessionLive({ ...session, revokedAt: T0 }, false, at(1))).toBe(false);
  });

  it("throttles activity writes to one per 60 seconds", () => {
    expect(shouldWriteActivity(T0, at(59))).toBe(false);
    expect(shouldWriteActivity(T0, at(60))).toBe(true);
  });
});
