import type { APIRequestContext, Page } from "@playwright/test";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// Peyda icon set (#434): the favicon and the apple-touch-icon are linked from the storefront and the admin
// head and resolve, and the header logo is a sharp, invertible mark. Needs the dev server with the mock SMS
// adapter and a local database for the admin sign-in.
test.describe.configure({ mode: "serial" });

const ADMIN_PHONE = "+989125550434";
let admin: AdminAccount;

test.beforeAll(async () => {
  admin = await createAdminAccount(ADMIN_PHONE);
});
test.afterAll(async () => {
  await admin?.cleanup();
});

async function expectIconsResolve(page: Page, request: APIRequestContext) {
  const hrefs = await page.evaluate(() => ({
    icon: [...document.querySelectorAll<HTMLLinkElement>('link[rel="icon"]')].map((link) => link.getAttribute("href")),
    apple: document.querySelector('link[rel="apple-touch-icon"]')?.getAttribute("href") ?? null,
  }));
  expect(hrefs.icon).toContain("/favicon.ico");
  expect(hrefs.apple).toBe("/icons/apple-touch-icon-180.png");
  for (const href of [...hrefs.icon, hrefs.apple]) {
    const response = await request.get(href!);
    expect(response.status(), href!).toBe(200);
    expect(response.headers()["content-type"], href!).toMatch(/^image\//);
  }
}

test("a storefront page links a favicon and an apple-touch-icon that resolve", async ({ page, request }) => {
  await gotoHydrated(page, "/");
  await expectIconsResolve(page, request);
  await gotoHydrated(page, "/en");
  await expectIconsResolve(page, request);
});

test("an admin page links a favicon and an apple-touch-icon that resolve", async ({ page, request }) => {
  await admin.signIn(page);
  await gotoHydrated(page, "/en/admin");
  await expect(page.locator('[data-surface="admin"]').first()).toBeAttached();
  await expectIconsResolve(page, request);
});

test("the full public icon set is served", async ({ request }) => {
  for (const path of [
    "/icons/icon-192.png",
    "/icons/icon-512.png",
    "/icons/icon-maskable-512.png",
    "/icons/apple-touch-icon-180.png",
    "/icons/badge-96.png",
    "/favicon-32.png",
    "/favicon.ico",
    "/logo.webp",
  ]) {
    expect((await request.get(path)).status(), path).toBe(200);
  }
});

async function expectSharpInvertibleLogo(page: Page, logo: ReturnType<Page["locator"]>) {
  await expect(logo).toBeVisible();
  const { natural, rendered } = await logo.evaluate((img: HTMLImageElement) => ({
    natural: img.naturalWidth,
    rendered: img.getBoundingClientRect().width,
  }));
  expect(natural).toBeGreaterThanOrEqual(rendered * 2);

  const filterFor = async (dark: boolean) => {
    await page.evaluate((on) => document.documentElement.classList.toggle("dark", on), dark);
    return logo.evaluate((img) => getComputedStyle(img).filter);
  };
  expect(await filterFor(false)).toBe("none");
  expect(await filterFor(true)).toContain("invert");
  await page.evaluate(() => document.documentElement.classList.remove("dark"));
}

test("the storefront header logo is sharp and inverts in dark mode", async ({ page }) => {
  await gotoHydrated(page, "/");
  await expectSharpInvertibleLogo(page, page.locator('header img[src="/logo.webp"]').first());
});

test("the admin sidebar logo is sharp and inverts in dark mode", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, "/en/admin");
  await expectSharpInvertibleLogo(page, page.locator('img[src="/logo.webp"]').first());
});
