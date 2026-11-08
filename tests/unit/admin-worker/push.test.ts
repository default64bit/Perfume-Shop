// @vitest-environment node
import { describe, expect, it } from "vitest";
import { registerPush } from "../../../shared/admin-worker/push";
import {
  adminLinkPath,
  badgeFor,
  buildNotification,
  decidePush,
  isAdminSession,
  parsePushPayload,
  pickClientToFocus,
  planClick,
  signInPath,
  type PushPayload,
} from "../../../shared/admin-worker/push-logic";
import type { WorkerClientLike, WorkerEventLike, WorkerScopeLike } from "../../../shared/admin-worker/scope";

const ORIGIN = "https://shop.example";
const payload = (over: Partial<PushPayload> = {}): PushPayload => ({
  notificationId: "n-1",
  title: "Order paid",
  body: "Order 10007 is paid",
  link: `${ORIGIN}/admin/orders/abc`,
  locale: "en",
  dir: "ltr",
  unread: 3,
  mustShow: false,
  ...over,
});

describe("parsePushPayload", () => {
  it("reads the server payload", () => {
    expect(parsePushPayload({ notificationId: "n-1", title: "T", body: "B", link: "/admin", locale: "en", dir: "ltr", unread: 4, mustShow: true })).toEqual({
      notificationId: "n-1", title: "T", body: "B", link: "/admin", locale: "en", dir: "ltr", unread: 4, mustShow: true,
    });
  });
  it("falls back for missing fields and rejects a body without a title", () => {
    expect(parsePushPayload({ title: "T" })).toMatchObject({ notificationId: null, body: "", link: null, locale: "fa", dir: "rtl", unread: 0, mustShow: false });
    expect(parsePushPayload({ title: "T", id: "x" })?.notificationId).toBe("x");
    expect(parsePushPayload({ body: "B" })).toBeNull();
    expect(parsePushPayload(null)).toBeNull();
    expect(parsePushPayload("text")).toBeNull();
  });
});

describe("decidePush", () => {
  const admin = (over = {}) => ({ url: `${ORIGIN}/en/admin/orders`, visibilityState: "visible", focused: true, ...over });
  it("polls the visible, focused admin window and shows nothing", () => {
    expect(decidePush(payload(), [{ url: `${ORIGIN}/`, visibilityState: "visible", focused: true }, admin()])).toEqual({ kind: "poll", clientIndexes: [1] });
  });
  it("shows when no admin window is both visible and focused", () => {
    expect(decidePush(payload(), [])).toEqual({ kind: "show" });
    expect(decidePush(payload(), [admin({ focused: false })])).toEqual({ kind: "show" });
    expect(decidePush(payload(), [admin({ visibilityState: "hidden" })])).toEqual({ kind: "show" });
    expect(decidePush(payload(), [{ url: `${ORIGIN}/profile`, visibilityState: "visible", focused: true }])).toEqual({ kind: "show" });
  });
  it("shows when mustShow is set even with a focused admin window", () => {
    expect(decidePush(payload({ mustShow: true }), [admin()])).toEqual({ kind: "show" });
  });
});

describe("buildNotification", () => {
  it("sets icon, badge, tag, renotify, language and direction", () => {
    expect(buildNotification(payload({ locale: "fa", dir: "rtl" }))).toEqual({
      title: "Order paid",
      options: { body: "Order 10007 is paid", icon: "/icons/icon-192.png", badge: "/icons/badge-96.png", tag: "n-1", renotify: false, lang: "fa", dir: "rtl", data: { id: "n-1", link: `${ORIGIN}/admin/orders/abc`, locale: "fa" } },
    });
  });
  it("leaves the tag out for a push without an id (the test push)", () => {
    expect("tag" in buildNotification(payload({ notificationId: null })).options).toBe(false);
  });
});

describe("badgeFor", () => {
  it("sets a count and clears at zero", () => {
    expect(badgeFor(5)).toEqual({ kind: "set", count: 5 });
    expect(badgeFor(0)).toEqual({ kind: "clear" });
    expect(badgeFor(Number.NaN)).toEqual({ kind: "clear" });
  });
});

describe("click planning", () => {
  it("keeps an admin link on this origin as a path", () => {
    expect(adminLinkPath(`${ORIGIN}/en/admin/orders/1?tab=x#top`, ORIGIN, "en")).toBe("/en/admin/orders/1?tab=x#top");
    expect(adminLinkPath("/admin/orders", ORIGIN, "fa")).toBe("/admin/orders");
  });
  it("falls back to the admin home for a missing, foreign or non-admin link", () => {
    expect(adminLinkPath(null, ORIGIN, "fa")).toBe("/admin");
    expect(adminLinkPath(null, ORIGIN, "en")).toBe("/en/admin");
    expect(adminLinkPath("https://evil.example/admin/x", ORIGIN, "en")).toBe("/en/admin");
    expect(adminLinkPath(`${ORIGIN}/profile`, ORIGIN, "fa")).toBe("/admin");
  });
  it("builds the locale's sign-in address returning to the admin link", () => {
    expect(signInPath("/admin/orders/1")).toBe("/sign-in?redirect=%2Fadmin%2Forders%2F1");
    expect(signInPath("/en/admin/orders/1")).toBe("/en/sign-in?redirect=%2Fen%2Fadmin%2Forders%2F1");
  });
  it("signed in as admin: mark read then open the link; otherwise sign in first", () => {
    const input = { link: `${ORIGIN}/en/admin/orders/1`, id: "n-1", locale: "en" as const, origin: ORIGIN };
    expect(planClick({ ...input, signedInAsAdmin: true })).toEqual({ kind: "admin", path: "/en/admin/orders/1", markReadId: "n-1" });
    expect(planClick({ ...input, signedInAsAdmin: false })).toEqual({ kind: "sign-in", path: "/en/sign-in?redirect=%2Fen%2Fadmin%2Forders%2F1" });
    expect(planClick({ ...input, id: null, signedInAsAdmin: true })).toMatchObject({ markReadId: null });
  });
  it("reads the session answer", () => {
    expect(isAdminSession({ loggedIn: true, user: { isAdmin: true } })).toBe(true);
    expect(isAdminSession({ loggedIn: true, user: { isAdmin: false } })).toBe(false);
    expect(isAdminSession({ loggedIn: false })).toBe(false);
    expect(isAdminSession(null)).toBe(false);
  });
  it("prefers the focused admin window, else any admin window, else none", () => {
    const clients = [{ url: `${ORIGIN}/` }, { url: `${ORIGIN}/admin`, focused: false }, { url: `${ORIGIN}/en/admin`, focused: true }];
    expect(pickClientToFocus(clients)).toBe(2);
    expect(pickClientToFocus(clients.slice(0, 2))).toBe(1);
    expect(pickClientToFocus(clients.slice(0, 1))).toBeNull();
  });
});

describe("the push module on a fake worker scope", () => {
  function fake(options: { windows?: WorkerClientLike[]; session?: unknown } = {}) {
    const listeners = new Map<string, (event: unknown) => void>();
    const log = { shown: [] as { title: string; options: unknown }[], badges: [] as string[], opened: [] as string[], fetched: [] as string[], messages: [] as unknown[], navigated: [] as string[], focused: 0 };
    const windows = options.windows ?? [];
    const scope: WorkerScopeLike = {
      addEventListener: (type, listener) => void listeners.set(type, listener as (event: unknown) => void),
      skipWaiting: async () => undefined,
      clients: {
        claim: async () => undefined,
        matchAll: async () => windows,
        openWindow: async (url) => void log.opened.push(url),
      },
      registration: { showNotification: async (title, opts) => void log.shown.push({ title, options: opts }) },
      navigator: { setAppBadge: async (n) => void log.badges.push(`set:${n}`), clearAppBadge: async () => void log.badges.push("clear") },
      location: { origin: ORIGIN },
      fetch: async (url) => {
        log.fetched.push(url);
        return { ok: true, json: async () => options.session ?? { loggedIn: false } };
      },
    };
    registerPush(scope);
    const dispatch = async (type: string, event: object) => {
      let pending: Promise<unknown> = Promise.resolve();
      listeners.get(type)!({ ...event, waitUntil: (promise: Promise<unknown>) => void (pending = promise) } satisfies WorkerEventLike);
      await pending;
    };
    return { log, dispatch, listeners };
  }
  const pushEvent = (body: unknown) => ({ data: { json: () => body } });
  const body = { notificationId: "n-1", title: "Order paid", body: "B", link: `${ORIGIN}/en/admin/orders/1`, locale: "en", dir: "ltr", unread: 2, mustShow: false };

  it("registers push and notificationclick only", () => {
    expect([...fake().listeners.keys()]).toEqual(["push", "notificationclick"]);
  });

  it("asks a focused admin window to poll and shows nothing, but still sets the badge", async () => {
    const posted: unknown[] = [];
    const { log, dispatch } = fake({ windows: [{ url: `${ORIGIN}/en/admin`, visibilityState: "visible", focused: true, postMessage: (m) => void posted.push(m) }] });
    await dispatch("push", pushEvent(body));
    expect(posted).toEqual([{ type: "admin-poll-now" }]);
    expect(log.shown).toEqual([]);
    expect(log.badges).toEqual(["set:2"]);
  });

  it("shows the notification when no admin window is focused and clears the badge at zero", async () => {
    const { log, dispatch } = fake();
    await dispatch("push", pushEvent({ ...body, unread: 0 }));
    expect(log.shown).toHaveLength(1);
    expect(log.shown[0]!.title).toBe("Order paid");
    expect(log.badges).toEqual(["clear"]);
  });

  it("still shows something for an unreadable push body", async () => {
    const { log, dispatch } = fake();
    await dispatch("push", { data: { json: () => { throw new Error("bad"); } } });
    expect(log.shown).toHaveLength(1);
  });

  const clickEvent = (closed: string[]) => ({ notification: { close: () => void closed.push("closed"), data: { id: "n-1", link: `${ORIGIN}/en/admin/orders/1`, locale: "en" } } });

  it("click signed out: closes, reads the session and opens the sign-in page (no mark-read)", async () => {
    const closed: string[] = [];
    const { log, dispatch } = fake({ session: { loggedIn: false } });
    await dispatch("notificationclick", clickEvent(closed));
    expect(closed).toEqual(["closed"]);
    expect(log.fetched).toEqual(["/api/v1/auth/session"]);
    expect(log.opened).toEqual(["/en/sign-in?redirect=%2Fen%2Fadmin%2Forders%2F1"]);
  });

  it("click as admin: marks read, then opens a new window when none is open", async () => {
    const { log, dispatch } = fake({ session: { loggedIn: true, user: { isAdmin: true } } });
    await dispatch("notificationclick", clickEvent([]));
    expect(log.fetched).toEqual(["/api/v1/auth/session", "/api/v1/admin/notifications/n-1/read"]);
    expect(log.opened).toEqual(["/en/admin/orders/1"]);
  });

  it("click as admin with an open admin window: navigates and focuses it", async () => {
    const calls: string[] = [];
    const client: WorkerClientLike = { url: `${ORIGIN}/en/admin`, focused: false, postMessage: () => undefined, navigate: async (url) => void calls.push(`navigate:${url}`), focus: async () => void calls.push("focus") };
    const { log, dispatch } = fake({ windows: [client], session: { loggedIn: true, user: { isAdmin: true } } });
    await dispatch("notificationclick", clickEvent([]));
    expect(calls).toEqual(["navigate:/en/admin/orders/1", "focus"]);
    expect(log.opened).toEqual([]);
  });
});
