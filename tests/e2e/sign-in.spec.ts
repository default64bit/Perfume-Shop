import type { Page } from "@playwright/test";
import { expect, test } from "./support/test";
import { gotoHydrated } from "./support/page";
import dotenv from "dotenv";
import pg from "pg";

// Needs the dev server (or a build) running with NUXT_SMS_PROVIDER=mock and APP_ENV=local so the
// code request returns `testCode`; the test still clicks Continue itself (no auto-submit).
dotenv.config({ quiet: true });

const PHONE_INPUT = "۰۹۱۲۵۵۵۰۱۲۳"; // Persian digits for 09125550123
const PHONE = "+989125550123";
const CART = JSON.stringify({ lines: [{ perfumeId: "p1", sizeId: "s1", quantity: 2 }] });

async function cleanup() {
  if (!process.env.DATABASE_URL) return;
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
  await client.connect();
  try {
    await client.query("DELETE FROM auth_sessions WHERE user_id IN (SELECT id FROM users WHERE phone_e164 = $1)", [PHONE]);
    for (const table of ["otp_send_events", "otp_challenges"]) await client.query(`DELETE FROM ${table} WHERE phone_e164 = $1`, [PHONE]);
    await client.query("DELETE FROM users WHERE phone_e164 = $1", [PHONE]);
  } finally {
    await client.end();
  }
}

// All flows share one phone number (and its server-side send limits), so they run one at a time.
test.describe.configure({ mode: "serial" });

test.beforeEach(cleanup);
test.afterAll(cleanup);

async function openDialog(page: Page, path: string, mobile: boolean) {
  await page.setViewportSize(mobile ? { width: 375, height: 800 } : { width: 1280, height: 800 });
  await gotoHydrated(page, path);
  await page.evaluate((cart) => localStorage.setItem("cart", cart), CART);
  const opener = mobile ? page.locator('[data-slot="mobile-tab-bar"] button').last() : page.locator('[data-slot="auth-slot"] button');
  await expect(opener).toBeVisible();
  await opener.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  return opener;
}

for (const [path, mobile] of [["/", false], ["/en", false], ["/en", true]] as const) {
  test(`happy path on ${path}${mobile ? " (mobile)" : ""}`, async ({ page }) => {
    const logs: string[] = [];
    page.on("console", (message) => logs.push(message.text()));
    const opener = await openDialog(page, path, mobile);
    const dialog = page.getByRole("dialog");

    // Phone step, with Persian digits typed in either locale.
    const phone = dialog.locator("input[type=tel]");
    await expect(phone).toBeFocused();
    await phone.fill(PHONE_INPUT);
    await phone.press("Enter");

    // Code step: test mode fills five LTR boxes; nothing is submitted until Continue.
    const boxes = dialog.locator('[data-slot="otp-box"]');
    await expect(boxes).toHaveCount(5);
    await expect(dialog.locator('[data-slot="test-mode-notice"]')).toBeVisible();
    await expect(dialog.locator('[data-slot="otp-field"]')).toHaveAttribute("dir", "ltr");
    const code = (await boxes.allInnerTexts()).join("").replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
    expect(code).toMatch(/^\d{5}$/);
    await expect(dialog).toBeVisible();

    await dialog.getByRole("button", { name: /Continue|ادامه/ }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    // The header flips to signed-in without a reload, and the cart is untouched.
    await expect(
      mobile ? page.locator('[data-slot="mobile-tab-bar"] a[href$="/profile"]') : page.getByRole("button", { name: /Account menu|منوی حساب/ }),
    ).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("cart"))).toBe(CART);
    expect(logs.join("\n")).not.toContain(code);
    void opener;
  });
}

test("Escape closes the dialog and focus returns to the opener", async ({ page }) => {
  const opener = await openDialog(page, "/en", false);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test("focus stays inside the open dialog", async ({ page }) => {
  await openDialog(page, "/en", false);
  for (let i = 0; i < 6; i += 1) {
    await page.keyboard.press("Tab");
    expect(await page.evaluate(() => !!document.activeElement?.closest('[role="dialog"]'))).toBe(true);
  }
});

test("an invalid number shows an error and sends no request", async ({ page }) => {
  let requests = 0;
  page.on("request", (request) => request.url().includes("/auth/otp/request") && (requests += 1));
  await openDialog(page, "/en", false);
  const dialog = page.getByRole("dialog");
  await dialog.locator("input[type=tel]").fill("12345");
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await dialog.locator("input[type=tel]").press("Enter");
  await expect(dialog.getByRole("alert")).toBeVisible();
  expect(requests).toBe(0);
});

test("the dialog fits a 320px viewport", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await gotoHydrated(page, "/en");
  await page.locator('[data-slot="mobile-tab-bar"] button').last().click(); // the Login tab; the Cart tab is a button too
  const box = await page.getByRole("dialog").boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(320);
});

async function signIn(page: Page, path = "/en") {
  await openDialog(page, path, false);
  const dialog = page.getByRole("dialog");
  await dialog.locator("input[type=tel]").fill(PHONE_INPUT);
  await dialog.locator("input[type=tel]").press("Enter");
  const boxes = dialog.locator('[data-slot="otp-box"]');
  await expect(boxes).toHaveCount(5);
  const code = (await boxes.allInnerTexts()).join("").replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
  return { dialog, code };
}

test("a wrong code clears the boxes and announces it, then the right code signs in", async ({ page }) => {
  const { dialog, code } = await signIn(page);
  const wrong = code === "99999" ? "11111" : "99999";
  await dialog.locator("input[autocomplete=one-time-code]").fill(wrong);
  await dialog.getByRole("button", { name: /Continue|ادامه/ }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  const boxes = dialog.locator('[data-slot="otp-box"]');
  expect((await boxes.allInnerTexts()).join("")).toBe("");
  await expect(dialog.locator("input[autocomplete=one-time-code]")).toBeFocused();
  // the message clears on the next keystroke
  await page.keyboard.type(code);
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await dialog.getByRole("button", { name: /Continue|ادامه/ }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Account menu|منوی حساب/ })).toBeVisible();
});

test("sign in, open the avatar menu from the keyboard, then sign out without a reload", async ({ page }) => {
  const { dialog } = await signIn(page);
  await page.evaluate((cart) => localStorage.setItem("cart", cart), CART);
  await dialog.getByRole("button", { name: /Continue|ادامه/ }).click();
  const avatar = page.getByRole("button", { name: /Account menu|منوی حساب/ });
  await expect(avatar).toBeVisible();
  // a name-less account shows the user icon, not an initial
  await expect(avatar.locator("svg")).toBeVisible();

  await page.evaluate(() => ((window as unknown as { __noReload: boolean }).__noReload = true));
  await avatar.focus();
  await page.keyboard.press("Enter");
  const menu = page.getByRole("menu");
  await expect(menu).toBeVisible();
  // Profile, Addresses, Orders, Wallet, Favorites, Sign out
  await expect(menu.getByRole("menuitem")).toHaveCount(6);
  await expect(menu.getByRole("menuitem", { name: "Addresses" })).toHaveAttribute("href", "/en/profile/addresses");
  await expect(menu.getByText(/Admin panel/)).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(avatar).toBeFocused();

  // Sign out asks first: Cancel keeps the session, and focus goes back to the avatar.
  await page.keyboard.press("Enter");
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toBeVisible();
  await expect(confirm.getByText("Sign out?")).toBeVisible();
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(confirm).toHaveCount(0);
  await expect(avatar).toBeVisible();
  expect(await page.evaluate(() => fetch("/api/v1/auth/session").then((r) => r.json()))).toMatchObject({ loggedIn: true });

  await avatar.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("menuitem", { name: "Sign out" }).click();
  await expect(confirm).toBeVisible();
  await confirm.getByRole("button", { name: "Sign out" }).click();
  await expect(page.locator('[data-slot="auth-slot"] button').filter({ hasText: /Login/ })).toBeVisible();
  await expect(page.locator("[data-sonner-toast]").filter({ hasText: /signed out/i })).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __noReload?: boolean }).__noReload)).toBe(true);
  expect(await page.evaluate(() => localStorage.getItem("cart"))).toBe(CART);
  // the session is really gone
  const session = await page.evaluate(() => fetch("/api/v1/auth/session").then((r) => r.json()));
  expect(session).toEqual({ loggedIn: false });
});

test("on a phone the footer is the way to sign out: Cancel keeps the session, confirming ends it", async ({ page }) => {
  await openDialog(page, "/en", true);
  const dialog = page.getByRole("dialog");
  await dialog.locator("input[type=tel]").fill(PHONE_INPUT);
  await dialog.locator("input[type=tel]").press("Enter");
  await expect(dialog.locator('[data-slot="otp-box"]')).toHaveCount(5);
  await dialog.getByRole("button", { name: /Continue|ادامه/ }).click();
  await expect(page.locator('[data-slot="mobile-tab-bar"] a[href$="/profile"]')).toBeVisible();
  // there is no avatar menu below lg
  await expect(page.getByRole("button", { name: /Account menu/ })).toHaveCount(0);

  const account = page.locator('[data-slot="site-footer"] nav[aria-label="Account"]');
  await expect(account.locator("li")).toHaveText(["Profile", "Orders", "Wallet", "Sign out"]);
  const signOut = account.getByRole("button", { name: "Sign out" });
  await signOut.scrollIntoViewIfNeeded();
  await signOut.click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm.getByText("Sign out?")).toBeVisible();
  await confirm.getByRole("button", { name: "Cancel" }).click();
  await expect(confirm).toHaveCount(0);
  await expect(signOut).toBeFocused();
  expect(await page.evaluate(() => fetch("/api/v1/auth/session").then((r) => r.json()))).toMatchObject({ loggedIn: true });

  await signOut.click();
  await confirm.getByRole("button", { name: "Sign out" }).click();
  await expect(page.locator("[data-sonner-toast]").filter({ hasText: /signed out/i })).toBeVisible();
  await expect(page.locator('[data-slot="mobile-tab-bar"] button').last()).toBeVisible();
  expect(await page.evaluate(() => fetch("/api/v1/auth/session").then((r) => r.json()))).toEqual({ loggedIn: false });
  await expect(account.getByRole("button", { name: "Sign in" })).toBeVisible();
});

test("the menu mirrors in RTL and still opens", async ({ page }) => {
  await signIn(page, "/");
  await page.getByRole("button", { name: /Continue|ادامه/ }).click();
  const avatar = page.getByRole("button", { name: /منوی حساب/ });
  await expect(avatar).toBeVisible();
  const box = await avatar.boundingBox();
  // in RTL the inline-end cluster sits at the left edge of the header
  expect(box!.x).toBeLessThan(640);
  await avatar.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menu")).toBeVisible();
});

test("signing out in Persian asks for confirmation, then ends the session and says so", async ({ page }) => {
  await signIn(page, "/");
  await page.getByRole("button", { name: /Continue|ادامه/ }).click();
  const avatar = page.getByRole("button", { name: /منوی حساب/ });
  await expect(avatar).toBeVisible();
  await avatar.click();
  await page.getByRole("menuitem", { name: "خروج" }).click();
  const confirm = page.getByRole("alertdialog");
  await expect(confirm).toBeVisible();
  await expect(confirm).toHaveCSS("direction", "rtl");
  await expect(confirm.getByText("از حساب خارج می\u200cشوید؟")).toBeVisible();
  await confirm.getByRole("button", { name: "انصراف" }).click();
  await expect(confirm).toHaveCount(0);
  await avatar.click();
  await page.getByRole("menuitem", { name: "خروج" }).click();
  await confirm.getByRole("button", { name: "خروج" }).click();
  await expect(page.locator('[data-slot="auth-slot"] button').filter({ hasText: /ورود/ })).toBeVisible();
  await expect(page.locator("[data-sonner-toast]").filter({ hasText: "از حساب خود خارج شدید." })).toBeVisible();
  expect(await page.evaluate(() => fetch("/api/v1/auth/session").then((r) => r.json()))).toEqual({ loggedIn: false });
});

async function signInOnPage(page: Page) {
  const form = page.locator("main form");
  await form.locator("input[type=tel]").fill(PHONE_INPUT);
  await form.locator("input[type=tel]").press("Enter");
  await expect(form.locator('[data-slot="otp-box"]')).toHaveCount(5);
  await form.getByRole("button", { name: /Continue|ادامه/ }).click();
}

test.describe("deep link sign-in", () => {
  test("a guest opening /en/profile is sent to /en/sign-in and lands back after signing in", async ({ page }) => {
    await gotoHydrated(page, "/en/profile");
    // The server redirects with %2F; after hydration the router shows the slashes unencoded.
    await expect(page).toHaveURL(/\/en\/sign-in\?redirect=(%2F|\/)en(%2F|\/)profile$/);
    await expect(page.locator("main form")).toBeVisible();
    await page.evaluate((cart) => localStorage.setItem("cart", cart), CART);
    await signInOnPage(page);
    await expect(page).toHaveURL(/\/en\/profile$/);
    expect(await page.evaluate(() => localStorage.getItem("cart"))).toBe(CART);
  });

  test("open-redirect attempts land on the home page", async ({ page }) => {
    await gotoHydrated(page, "/en/sign-in?redirect=%2F%2Fevil.example");
    await signInOnPage(page);
    await expect(page).toHaveURL(/\/en\/?$/);
  });

  test("/sign-in is uncached and noindex", async ({ request }) => {
    const response = await request.get("/en/sign-in");
    expect(response.headers()["cache-control"]).toContain("no-store");
    expect(response.headers()["x-robots-tag"]).toContain("noindex");
  });
});

test.describe("sign-in intent", () => {
  const seed = (page: Page) =>
    page.evaluate(() =>
      sessionStorage.setItem(
        "sign-in-intent",
        JSON.stringify({ kind: "favorite", payload: { perfumeId: "p1" }, returnPath: "/en", createdAt: Date.now() }),
      ),
    );

  test("a favorite intent shows its context, runs once after sign-in and is then gone", async ({ page }) => {
    await gotoHydrated(page, "/en/sign-in");
    await seed(page);
    await page.reload();
    await expect(page.locator('[data-slot="intent-context"]')).toBeVisible();
    await signInOnPage(page);
    // The favorite handler refuses a malformed perfume id, so the intent is dropped with an explanation,
    // once. (The return path is an existing page: a 404 would replace the app, toaster included.)
    await expect(page.getByText(/couldn't finish that action/i)).toBeVisible();
    await expect(page).toHaveURL(/\/en\/?$/);
    expect(await page.evaluate(() => sessionStorage.getItem("sign-in-intent"))).toBeNull();
  });
});
