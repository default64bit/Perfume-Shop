import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// The installable admin app per locale (admin-shell spec "Installable admin app"; ADR-0034): manifest and worker behind
// the admin 404 gate, registration only on admin pages, the cache-free worker, the CSP, and the Install entry points
// (the browser's `beforeinstallprompt` is stubbed). The worker never touches push in this slice.
test.describe.configure({ mode: "serial", timeout: 60_000 });

let admin: AdminAccount;
test.beforeAll(async () => {
  admin = await createAdminAccount("+989125550437", { permissions: ["manage-shop-content"] });
});
test.afterAll(async () => admin?.cleanup());

const ADDRESSES = ["/admin/manifest.webmanifest", "/en/admin/manifest.webmanifest", "/admin/sw.js", "/en/admin/sw.js"];

test("signed out, both manifests and both workers answer the plain 404", async ({ request }) => {
  for (const path of ADDRESSES) expect((await request.get(path)).status(), path).toBe(404);
});

for (const path of ["/", "/en"]) {
  test(`the storefront ${path} has no manifest link and registers no worker`, async ({ page }) => {
    await gotoHydrated(page, path);
    await expect(page.locator("link[rel='manifest']")).toHaveCount(0);
    expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length)).toBe(0);
  });
}

for (const [prefix, scope, name] of [
  ["", "/admin", "مدیریت پیدا"],
  ["/en", "/en/admin", "Peyda Admin"],
] as const) {
  test(`${scope}: links its own manifest, registers its own cache-free worker, raises no CSP violation`, async ({ page }) => {
    await page.addInitScript(() => {
      const store: string[] = [];
      (window as unknown as { __csp: string[] }).__csp = store;
      document.addEventListener("securitypolicyviolation", (event) => store.push(`${event.violatedDirective} ${event.blockedURI}`));
    });
    await admin.signIn(page);
    await gotoHydrated(page, `${prefix}/admin`);

    const link = page.locator("link[rel='manifest']");
    await expect(link).toHaveCount(1);
    await expect(link).toHaveAttribute("href", `${scope}/manifest.webmanifest`);
    await expect(link).toHaveAttribute("crossorigin", "use-credentials");

    const manifest = await (await page.request.get(`${scope}/manifest.webmanifest`)).json();
    expect(manifest).toMatchObject({ id: scope, scope, start_url: scope, name, display: "standalone", background_color: "#F6F0E9" });

    const workerResponse = await page.request.get(`${scope}/sw.js`);
    expect(workerResponse.headers()["service-worker-allowed"]).toBe(scope);
    expect(workerResponse.headers()["content-type"]).toContain("javascript");
    const source = await workerResponse.text();
    expect(source).not.toMatch(/["']fetch["']/);
    expect(source).not.toMatch(/\bcaches\b/);

    const registered = await page.evaluate(async () => {
      const registration = await navigator.serviceWorker.ready;
      return { scope: new URL(registration.scope).pathname, script: registration.active ? new URL(registration.active.scriptURL).pathname : null };
    });
    expect(registered).toEqual({ scope, script: `${scope}/sw.js` });
    // The dev server (this suite) reports its own `script-src eval`; the worker and manifest directives must be silent.
    const violations = await page.evaluate(() => (window as unknown as { __csp: string[] }).__csp);
    expect(violations.filter((entry) => /^(worker-src|manifest-src|script-src (?!eval))/.test(entry))).toEqual([]);
  });
}

async function dispatchInstallPrompt(page: import("@playwright/test").Page) {
  await page.evaluate(() => {
    const event = new Event("beforeinstallprompt", { cancelable: true }) as Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> };
    event.prompt = async () => {
      (window as unknown as { __prompted: number }).__prompted = ((window as unknown as { __prompted?: number }).__prompted ?? 0) + 1;
    };
    event.userChoice = Promise.resolve({ outcome: "accepted" });
    window.dispatchEvent(event);
  });
}

test("Install: the address-bar hint, then the button and the menu entry once the browser offers the prompt", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, "/en/admin/account/notifications");
  const card = page.locator("[data-slot='device-install']");
  await expect(card.locator("[data-slot='device-install-hint']")).toHaveText("Use the install icon in your browser's address bar");
  await expect(card.getByRole("button")).toHaveCount(0);

  await dispatchInstallPrompt(page);
  const button = card.getByRole("button", { name: "Install Peyda Admin" });
  await expect(button).toBeVisible();
  await page.getByRole("button", { name: "Account menu" }).click();
  await expect(page.locator("[data-slot='admin-install-item']")).toHaveText("Install app");
  await page.keyboard.press("Escape");

  await button.click();
  expect(await page.evaluate(() => (window as unknown as { __prompted: number }).__prompted)).toBe(1);
  // The event is single-use: the button is gone until the browser fires a new one.
  await expect(card.locator("[data-slot='device-install-hint']")).toBeVisible();
});

test("Install: the Persian card shows the Persian hint, RTL", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, "/admin/account/notifications");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.locator("[data-slot='device-install-hint']")).toHaveText("از نماد نصب در نوار آدرس مرورگر استفاده کنید");
});

test("Install: running as the installed app shows 'Installed app' and no button or menu entry", async ({ page }) => {
  await page.addInitScript(() => {
    const original = window.matchMedia.bind(window);
    window.matchMedia = (query: string) => (query.includes("display-mode: standalone") ? ({ matches: true, media: query, addEventListener: () => undefined, removeEventListener: () => undefined } as unknown as MediaQueryList) : original(query));
  });
  await admin.signIn(page);
  await gotoHydrated(page, "/en/admin/account/notifications");
  const card = page.locator("[data-slot='device-install']");
  await expect(card).toContainText("Installed app ✓");
  await dispatchInstallPrompt(page);
  await expect(card.getByRole("button")).toHaveCount(0);
  await page.getByRole("button", { name: "Account menu" }).click();
  await expect(page.locator("[data-slot='admin-install-item']")).toHaveCount(0);
});

test("Install: hidden on iOS", async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, "userAgent", { get: () => "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15" }));
  await admin.signIn(page);
  await gotoHydrated(page, "/en/admin/account/notifications");
  await expect(page.locator("[data-slot='this-device']")).toBeVisible();
  await expect(page.locator("[data-slot='device-install']")).toHaveCount(0);
});

test("the app badge follows the unread count where the browser supports it", async ({ page }) => {
  await page.addInitScript(() => {
    const calls: string[] = [];
    (window as unknown as { __badge: string[] }).__badge = calls;
    Object.assign(navigator, { setAppBadge: async (n: number) => void calls.push(`set:${n}`), clearAppBadge: async () => void calls.push("clear") });
  });
  await admin.signIn(page);
  await gotoHydrated(page, "/en/admin");
  await expect.poll(() => page.evaluate(() => (window as unknown as { __badge: string[] }).__badge.length)).toBeGreaterThan(0);
  const calls = await page.evaluate(() => (window as unknown as { __badge: string[] }).__badge);
  expect(calls.every((call) => call === "clear" || /^set:\d+$/.test(call))).toBe(true);
});
