import AxeBuilder from "@axe-core/playwright";
import type { Page, Route } from "@playwright/test";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated, settleAnimations } from "./support/page";
import { expect, test } from "./support/test";

// Push in the admin's browser (admin-notifications spec "Notification settings page", "Live inbox"; issue #440). The
// dev server has no VAPID keys, so the settings answer and the push-subscriptions API are replaced with an in-memory
// fake, and the browser's `Notification` / `PushManager` / permission are stubbed (state kept in localStorage so a
// reload and the other locale's worker see the same browser). The real worker registrations are used. A real push
// service cannot be reached from here: the worker's push and click handling is covered by unit tests on the built
// modules (tests/unit/admin-worker/push.test.ts).
test.describe.configure({ mode: "serial", timeout: 90_000 });

let admin: AdminAccount;
test.beforeAll(async () => {
  admin = await createAdminAccount("+989125550440", { permissions: ["manage-shop-content"] });
});
test.afterAll(async () => admin?.cleanup());

const VAPID = "BEl62iUYgUivxIkv69yViEuiBIa-ib37J8xQmIldRhFAqMZAJ8TU3XWkxPaBdfEwsrHjgpaHKCxEJzFwDcVaKDE";
const PAGE = (prefix: string) => `${prefix}/admin/account/notifications`;
const deviceCard = (page: Page) => page.locator("[data-slot='device-push']");
const banner = (page: Page) => page.locator("[data-slot='admin-push-banner']");

interface Device { id: string; deviceLabel: string; localeScope: "fa" | "en"; createdAt: string; lastSuccessAt: string | null }
interface World {
  devices: Device[];
  calls: string[];
  bodies: unknown[];
  testAnswer: { status: number; json: unknown };
  settingsPuts: unknown[];
  deleteFails: boolean;
}

interface Options {
  availability?: "operational" | "not_configured" | "degraded";
  perm?: "default" | "granted" | "denied";
  /** What `Notification.requestPermission()` answers. */
  next?: "granted" | "denied" | "default";
  /** Worker scope to subscription endpoint, already held by the browser. */
  subs?: Record<string, string>;
  /** The device id this browser remembers. */
  deviceId?: string;
  noPush?: boolean;
  ios?: boolean;
  devices?: Device[];
}

/** Replaces the settings and push-subscription answers and stubs the browser's push surface. */
async function setup(page: Page, options: Options = {}): Promise<World> {
  const world: World = { devices: options.devices ?? [], calls: [], bodies: [], testAnswer: { status: 200, json: { result: "sent" } }, settingsPuts: [], deleteFails: false };
  const availability = options.availability ?? "operational";
  const settings = () => ({
    locale: "fa",
    ...(availability === "not_configured" ? {} : { vapidPublicKey: VAPID }),
    channels: [{ key: "push", availability, connected: world.devices.length > 0, enabled: true, since: availability === "degraded" ? new Date(Date.now() - 3_600_000).toISOString() : null, connectUrl: null }],
  });
  await page.route(/\/api\/v1\/admin\/account\/notification-settings$/, (route) => {
    if (route.request().method() === "PUT") {
      world.settingsPuts.push(route.request().postDataJSON());
      return route.fulfill({ json: settings() });
    }
    return route.fulfill({ json: settings() });
  });
  await page.route(/\/api\/v1\/admin\/account\/push-subscriptions(\/.*)?$/, async (route: Route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace("/api/v1/admin/account/push-subscriptions", "");
    const method = request.method();
    if (method === "GET") return route.fulfill({ json: world.devices });
    if (method === "POST" && path === "") {
      const body = request.postDataJSON() as { endpoint: string; localeScope: "fa" | "en" };
      world.calls.push(`POST subscribe ${body.localeScope}`);
      world.bodies.push(body);
      const device: Device = { id: `dev-${world.calls.length}`, deviceLabel: "Chrome on Linux", localeScope: body.localeScope, createdAt: new Date().toISOString(), lastSuccessAt: null };
      world.devices.push(device);
      return route.fulfill({ status: 201, json: device });
    }
    if (method === "DELETE" && path === "") {
      const body = request.postDataJSON() as { endpoint: string };
      world.calls.push(`DELETE endpoint ${body.endpoint}`);
      if (world.deleteFails) return route.fulfill({ status: 500, json: {} });
      world.devices.shift();
      return route.fulfill({ status: 204, body: "" });
    }
    if (method === "DELETE") {
      world.calls.push(`DELETE id ${path.slice(1)}`);
      world.devices = world.devices.filter((device) => device.id !== path.slice(1));
      return route.fulfill({ status: 204, body: "" });
    }
    if (method === "POST" && path.endsWith("/test")) {
      world.calls.push(`POST test ${path.split("/")[1]}`);
      return route.fulfill({ status: world.testAnswer.status, json: world.testAnswer.json });
    }
    return route.continue();
  });

  await page.addInitScript(
    (seed) => {
      const read = () => JSON.parse(localStorage.getItem("__fake") ?? "{}");
      const write = (value: unknown) => localStorage.setItem("__fake", JSON.stringify(value));
      if (localStorage.getItem("__fake") === null) {
        write({ perm: seed.perm, next: seed.next, subs: seed.subs, counter: 0 });
        if (seed.deviceId) localStorage.setItem("peyda-admin:push-device-id", seed.deviceId);
      }
      const FakeNotification = function () {};
      Object.defineProperty(FakeNotification, "permission", { get: () => read().perm });
      Object.defineProperty(FakeNotification, "requestPermission", {
        value: () => {
          const state = read();
          state.perm = state.next;
          write(state);
          return Promise.resolve(state.perm);
        },
      });
      Object.defineProperty(window, "Notification", { value: FakeNotification, configurable: true, writable: true });
      const make = (endpoint?: string) =>
        endpoint
          ? {
              endpoint,
              toJSON: () => ({ endpoint, keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) } }),
              unsubscribe: async () => {
                const state = read();
                state.subs = Object.fromEntries(Object.entries(state.subs ?? {}).filter(([, value]) => value !== endpoint));
                write(state);
                return true;
              },
            }
          : null;
      Object.defineProperty(ServiceWorkerRegistration.prototype, "pushManager", {
        configurable: true,
        get(this: ServiceWorkerRegistration) {
          const scope = new URL(this.scope).pathname.replace(/\/$/, "");
          return {
            getSubscription: async () => make(read().subs?.[scope]),
            subscribe: async () => {
              const state = read();
              state.counter += 1;
              state.subs = state.subs ?? {};
              state.subs[scope] = `https://push.example/${scope.replace(/\//g, "-")}-${state.counter}`;
              write(state);
              return make(state.subs[scope]);
            },
            permissionState: async () => read().perm,
          };
        },
      });
      if (seed.noPush) delete (window as unknown as { PushManager?: unknown }).PushManager;
      if (seed.ios) Object.defineProperty(navigator, "userAgent", { get: () => "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15" });
    },
    { perm: options.perm ?? "default", next: options.next ?? "granted", subs: options.subs ?? {}, deviceId: options.deviceId ?? "", noPush: options.noPush ?? false, ios: options.ios ?? false },
  );
  return world;
}

const fakeState = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem("__fake") ?? "{}") as { perm: string; subs: Record<string, string> });
const iso = (offsetMs = 0) => new Date(Date.now() + offsetMs).toISOString();

test("not configured in this shop: no Push here block and no banner", async ({ page }) => {
  await setup(page, { availability: "not_configured" });
  await admin.signIn(page);
  await gotoHydrated(page, PAGE("/en"));
  await expect(page.locator("[data-slot='this-device']")).toBeVisible();
  await expect(deviceCard(page)).toHaveCount(0);
  await expect(banner(page)).toHaveCount(0);
  await expect(page.locator("[data-slot='channel-push']")).toContainText("Not available in this shop");
  await expect(page.locator("[data-slot='channel-push']").getByRole("switch")).toBeDisabled();
});

test("blocked permission, unsupported browser and iOS not installed replace the buttons with an explanation", async ({ page }) => {
  await setup(page, { perm: "denied" });
  await admin.signIn(page);
  await gotoHydrated(page, PAGE("/en"));
  await expect(deviceCard(page)).toHaveAttribute("data-state", "denied");
  await expect(deviceCard(page)).toContainText("Notifications are blocked for this site.");
  await expect(deviceCard(page)).toContainText("browser's site settings");
  await expect(deviceCard(page).getByRole("button")).toHaveCount(0);
  await expect(banner(page)).toHaveCount(0);
});

test("a browser without push support says so", async ({ page }) => {
  await setup(page, { noPush: true });
  await admin.signIn(page);
  await gotoHydrated(page, PAGE("/en"));
  await expect(deviceCard(page)).toHaveAttribute("data-state", "unsupported");
  await expect(deviceCard(page)).toContainText("This browser can't receive push notifications.");
  await expect(deviceCard(page)).toContainText("Your inbox and Telegram still work.");
  await expect(deviceCard(page).getByRole("button")).toHaveCount(0);
  await expect(banner(page)).toHaveCount(0);
});

test("iOS Safari that is not installed asks for the Home Screen first", async ({ page }) => {
  await setup(page, { ios: true, noPush: true });
  await admin.signIn(page);
  await gotoHydrated(page, PAGE("/en"));
  await expect(deviceCard(page)).toHaveAttribute("data-state", "ios-not-installed");
  await expect(deviceCard(page)).toContainText("Add Peyda Admin to your Home Screen first.");
  await expect(deviceCard(page)).toContainText("Add to Home Screen");
  await expect(deviceCard(page).getByRole("button")).toHaveCount(0);
  await expect(banner(page)).toHaveCount(0);
});

test("a degraded channel says since when and keeps the controls", async ({ page }) => {
  await setup(page, { availability: "degraded" });
  await admin.signIn(page);
  await gotoHydrated(page, PAGE("/en"));
  await expect(deviceCard(page).locator("[data-slot='device-push-degraded']")).toContainText(/Push is temporarily unavailable since .+\. Your inbox still has everything\./);
  await expect(deviceCard(page).getByRole("button", { name: "Turn on push here" })).toBeVisible();
  await expect(banner(page)).toHaveCount(0); // not operational
});

test("turn on asks permission on the click, subscribes this locale and registers it; then test and turn off", async ({ page }) => {
  const world = await setup(page);
  await admin.signIn(page);
  await gotoHydrated(page, PAGE("/en"));
  await expect(deviceCard(page).locator("[data-slot='device-push-badge']")).toHaveText("This browser: Off");
  expect((await fakeState(page)).perm).toBe("default");
  await deviceCard(page).getByRole("button", { name: "Turn on push here" }).click();
  await expect(page.getByText("Push is on for this browser.")).toBeVisible();
  await expect(deviceCard(page).locator("[data-slot='device-push-badge']")).toHaveText("This browser: On");
  expect(world.calls).toEqual(["POST subscribe en"]);
  expect(world.bodies[0]).toMatchObject({ localeScope: "en", keys: { p256dh: "B".repeat(87), auth: "a".repeat(22) } });
  expect(Object.keys((await fakeState(page)).subs)).toEqual(["/en/admin"]);
  // This browser is marked in Your account and has no Remove button.
  const row = page.locator("[data-slot='push-device']");
  await expect(row).toContainText("Chrome on Linux");
  await expect(row.locator("[data-slot='push-device-this']")).toHaveText("(this browser)");
  await expect(row.getByRole("button", { name: /Remove/ })).toHaveCount(0);
  await expect(row).toContainText("never");

  await deviceCard(page).getByRole("button", { name: "Send test notification" }).click();
  await expect(page.getByText("Test notification sent.")).toBeVisible();
  expect(world.calls.at(-1)).toMatch(/^POST test dev-/);

  await deviceCard(page).getByRole("button", { name: "Turn off here" }).click();
  await expect(page.getByText("Push is off for this browser.")).toBeVisible();
  await expect(deviceCard(page).locator("[data-slot='device-push-badge']")).toHaveText("This browser: Off");
  expect(world.calls.at(-1)).toMatch(/^DELETE endpoint https:\/\/push\.example\/-en-admin-1$/);
  expect((await fakeState(page)).subs).toEqual({});
  await expect(page.locator("[data-slot='push-devices-empty']")).toBeVisible();
});

test("test notification answers: rejected, unavailable and the 30 second pace", async ({ page }) => {
  const world = await setup(page, { perm: "granted", subs: { "/en/admin": "https://push.example/-en-admin-9" }, deviceId: "dev-seed", devices: [{ id: "dev-seed", deviceLabel: "Chrome on Linux", localeScope: "en", createdAt: iso(-1000), lastSuccessAt: null }] });
  await admin.signIn(page);
  await gotoHydrated(page, PAGE("/en"));
  const test_ = deviceCard(page).getByRole("button", { name: "Send test notification" });
  world.testAnswer = { status: 200, json: { result: "rejected" } };
  await test_.click();
  await expect(page.getByText("The push service no longer knows this browser. Turn push off and on again.")).toBeVisible();
  world.testAnswer = { status: 200, json: { result: "unavailable" } };
  await test_.click();
  await expect(page.getByText("Push is unavailable right now. Try again later.")).toBeVisible();
  world.testAnswer = { status: 429, json: { statusCode: 429, data: { code: "push_test_rate_limited", retryAfter: 20 } } };
  await test_.click();
  await expect(page.getByText("Wait a little before sending another test.")).toBeVisible();
});

test("turning on in English first removes the Persian worker's subscription, in the browser and on the server", async ({ page }) => {
  const world = await setup(page, { perm: "granted", subs: { "/admin": "https://push.example/-admin-0" }, deviceId: "dev-fa", devices: [{ id: "dev-fa", deviceLabel: "Chrome on Linux", localeScope: "fa", createdAt: iso(-5000), lastSuccessAt: null }] });
  await admin.signIn(page);
  // Both locales' workers must be registered for the cleanup to see them.
  await gotoHydrated(page, "/admin");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await gotoHydrated(page, PAGE("/en"));
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(2);

  // This locale's worker holds nothing yet, so push reads Off here.
  await expect(deviceCard(page).locator("[data-slot='device-push-badge']")).toHaveText("This browser: Off");
  await deviceCard(page).getByRole("button", { name: "Turn on push here" }).click();
  await expect(deviceCard(page).locator("[data-slot='device-push-badge']")).toHaveText("This browser: On");
  expect(world.calls).toEqual(["DELETE endpoint https://push.example/-admin-0", "POST subscribe en"]);
  const subs = (await fakeState(page)).subs;
  expect(Object.keys(subs)).toEqual(["/en/admin"]);
  expect(world.devices).toHaveLength(1);
  expect(world.devices[0]).toMatchObject({ localeScope: "en" });
});

test("a denied permission prompt shows the blocked explanation and never brings the banner back", async ({ page }) => {
  const world = await setup(page, { next: "denied" });
  await admin.signIn(page);
  await gotoHydrated(page, PAGE("/en"));
  await expect(banner(page)).toBeVisible();
  await banner(page).getByRole("button", { name: "Turn on" }).click();
  await expect(deviceCard(page)).toHaveAttribute("data-state", "denied");
  await expect(banner(page)).toHaveCount(0);
  expect(world.calls).toEqual([]);
  await page.reload();
  await expect(deviceCard(page)).toHaveAttribute("data-state", "denied");
  await expect(banner(page)).toHaveCount(0);
});

test("a dismissed permission prompt leaves push off, with a note", async ({ page }) => {
  await setup(page, { next: "default" });
  await admin.signIn(page);
  await gotoHydrated(page, PAGE("/en"));
  await deviceCard(page).getByRole("button", { name: "Turn on push here" }).click();
  await expect(page.getByText("Permission wasn't given, so push stays off.")).toBeVisible();
  await expect(deviceCard(page).locator("[data-slot='device-push-badge']")).toHaveText("This browser: Off");
});

test("Your devices: label, last notified, Remove on other devices is immediate and not part of Save", async ({ page }) => {
  const world = await setup(page, {
    perm: "granted",
    subs: { "/en/admin": "https://push.example/-en-admin-9" },
    deviceId: "dev-here",
    devices: [
      { id: "dev-here", deviceLabel: "Chrome on Linux", localeScope: "en", createdAt: iso(-9000), lastSuccessAt: iso(-60_000) },
      { id: "dev-other", deviceLabel: "Firefox on Windows", localeScope: "fa", createdAt: iso(-8000), lastSuccessAt: null },
    ],
  });
  await admin.signIn(page);
  await gotoHydrated(page, PAGE("/en"));
  const rows = page.locator("[data-slot='push-device']");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText("Chrome on Linux");
  await expect(rows.nth(0)).toContainText("(this browser)");
  await expect(rows.nth(0)).toContainText(/last notified .+/);
  await expect(rows.nth(1)).toContainText("Firefox on Windows");
  await expect(rows.nth(1)).toContainText("never");
  await expect(page.getByRole("button", { name: /^Remove/ })).toHaveCount(1);

  await page.getByRole("button", { name: "Remove Firefox on Windows" }).click();
  await expect(page.getByText("Device removed.")).toBeVisible();
  await expect(rows).toHaveCount(1);
  expect(world.calls).toEqual(["DELETE id dev-other"]);
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  expect(world.settingsPuts).toEqual([]);
});

test("the Browser push switch is saved with Save", async ({ page }) => {
  const world = await setup(page, { perm: "granted", subs: { "/en/admin": "https://push.example/-en-admin-9" }, deviceId: "dev-here", devices: [{ id: "dev-here", deviceLabel: "Chrome on Linux", localeScope: "en", createdAt: iso(-9000), lastSuccessAt: null }] });
  await admin.signIn(page);
  await gotoHydrated(page, PAGE("/en"));
  const toggle = page.locator("[data-slot='channel-push']").getByRole("switch", { name: "Send my notifications as push" });
  await expect(toggle).toBeChecked();
  await toggle.click();
  expect(world.settingsPuts).toEqual([]);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Notification settings saved.")).toBeVisible();
  expect(world.settingsPuts).toEqual([{ channels: { push: false }, locale: "fa" }]);
});

test("the banner shows once, 'Not now' is remembered in this browser, and Turn on subscribes", async ({ page }) => {
  const world = await setup(page);
  await admin.signIn(page);
  await gotoHydrated(page, "/en/admin");
  await expect(banner(page)).toContainText("Get new-order alerts on this computer even when the admin is closed.");
  await banner(page).getByRole("button", { name: "Not now" }).click();
  await expect(banner(page)).toHaveCount(0);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-hydrated", "true");
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
  await expect(banner(page)).toHaveCount(0);
  expect(world.calls).toEqual([]);
});

test("the banner's Turn on grants, subscribes and disappears for good", async ({ page }) => {
  const world = await setup(page);
  await admin.signIn(page);
  await gotoHydrated(page, "/en/admin");
  await banner(page).getByRole("button", { name: "Turn on" }).click();
  await expect(page.getByText("Push is on for this browser.")).toBeVisible();
  await expect(banner(page)).toHaveCount(0);
  expect(world.calls).toEqual(["POST subscribe en"]);
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-hydrated", "true");
  await expect(banner(page)).toHaveCount(0);
});

for (const [name, options] of [
  ["permission already granted", { perm: "granted" }],
  ["permission denied", { perm: "denied" }],
  ["this browser already subscribed", { perm: "default", subs: { "/en/admin": "https://push.example/-en-admin-9" } }],
  ["push not operational", { availability: "degraded" }],
  ["push not supported", { noPush: true }],
] as [string, Options][]) {
  test(`the banner stays hidden when ${name}`, async ({ page }) => {
    await setup(page, options);
    await admin.signIn(page);
    await gotoHydrated(page, "/en/admin");
    await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await expect(banner(page)).toHaveCount(0);
  });
}

test("a worker 'poll now' message makes the page poll the counts at once", async ({ page }) => {
  await setup(page, { perm: "granted" });
  let polls = 0;
  page.on("request", (request) => {
    if (request.url().includes("/api/v1/admin/nav-counts")) polls += 1;
  });
  await admin.signIn(page);
  await gotoHydrated(page, "/en/admin");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect.poll(() => polls).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  const before = polls;
  await page.evaluate(() => navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { type: "admin-poll-now" } })));
  await expect.poll(() => polls).toBe(before + 1);
  // Any other message is ignored.
  await page.evaluate(() => navigator.serviceWorker.dispatchEvent(new MessageEvent("message", { data: { type: "something-else" } })));
  await page.waitForTimeout(500);
  expect(polls).toBe(before + 1);
});

async function signOut(page: Page) {
  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("menuitem", { name: "Sign out" }).click();
}

test("sign-out removes this browser's subscription first, on the server and in the browser", async ({ page }) => {
  const world = await setup(page, { perm: "granted", subs: { "/en/admin": "https://push.example/-en-admin-9" }, deviceId: "dev-here", devices: [{ id: "dev-here", deviceLabel: "Chrome on Linux", localeScope: "en", createdAt: iso(-9000), lastSuccessAt: null }] });
  await admin.signIn(page);
  await gotoHydrated(page, "/en/admin");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await signOut(page);
  await expect(page).not.toHaveURL(/\/admin/);
  expect(world.calls).toEqual(["DELETE endpoint https://push.example/-en-admin-9"]);
  expect((await fakeState(page)).subs).toEqual({});
  expect(await page.evaluate(() => localStorage.getItem("peyda-admin:push-device-id"))).toBeNull();
});

test("a failed removal never blocks sign-out", async ({ page }) => {
  const world = await setup(page, { perm: "granted", subs: { "/en/admin": "https://push.example/-en-admin-9" }, deviceId: "dev-here", devices: [{ id: "dev-here", deviceLabel: "Chrome on Linux", localeScope: "en", createdAt: iso(-9000), lastSuccessAt: null }] });
  world.deleteFails = true;
  await admin.signIn(page);
  await gotoHydrated(page, "/en/admin");
  await page.evaluate(() => navigator.serviceWorker.ready);
  await signOut(page);
  await expect(page).not.toHaveURL(/\/admin/);
  expect(world.calls).toEqual(["DELETE endpoint https://push.example/-en-admin-9"]);
  // Signed out for real: the admin address answers the plain 404 again.
  expect((await page.request.get("/en/admin")).status()).toBe(404);
});

test("sign-out with no subscription goes straight through", async ({ page }) => {
  const world = await setup(page, { perm: "default" });
  await admin.signIn(page);
  await gotoHydrated(page, "/en/admin");
  await signOut(page);
  await expect(page).not.toHaveURL(/\/admin/);
  expect(world.calls).toEqual([]);
});

test("Persian: the Push here card and the banner read Persian, right to left", async ({ page }) => {
  await setup(page);
  await admin.signIn(page);
  await gotoHydrated(page, PAGE(""));
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(banner(page)).toContainText("حتی وقتی مدیریت بسته است، اعلان سفارش‌های جدید را روی این رایانه بگیرید.");
  await expect(deviceCard(page).locator("[data-slot='device-push-badge']")).toHaveText("این مرورگر: خاموش");
  await expect(deviceCard(page).getByRole("button", { name: "روشن کردن اعلان در این دستگاه" })).toBeVisible();
  await expect(page.locator("[data-slot='channel-push']")).toContainText("اعلان مرورگر");
});

for (const [prefix, locale] of [
  ["", "fa"],
  ["/en", "en"],
] as const) {
  for (const state of ["off", "on", "denied"] as const) {
    test(`${locale} · ${state}: the settings page passes axe`, async ({ page }) => {
      const subscribed = state === "on";
      await setup(page, {
        perm: state === "on" ? "granted" : state === "denied" ? "denied" : "default",
        subs: subscribed ? { [`${prefix}/admin`]: "https://push.example/-x-1" } : {},
        deviceId: subscribed ? "dev-here" : "",
        devices: [
          ...(subscribed ? [{ id: "dev-here", deviceLabel: "Chrome on Linux", localeScope: locale, createdAt: iso(-9000), lastSuccessAt: iso(-60_000) } satisfies Device] : []),
          { id: "dev-other", deviceLabel: "Firefox on Windows", localeScope: "fa", createdAt: iso(-8000), lastSuccessAt: null },
        ],
      });
      await admin.signIn(page);
      await gotoHydrated(page, PAGE(prefix));
      await expect(deviceCard(page)).toHaveAttribute("data-state", state);
      await expect(page.locator("[data-slot='push-device']").first()).toBeVisible();
      await settleAnimations(page);
      const violations = (await new AxeBuilder({ page }).exclude("[data-slot='breadcrumb-item']").analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`);
      expect(violations).toEqual([]);
    });
  }
}
