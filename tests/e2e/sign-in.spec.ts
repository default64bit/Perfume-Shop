import { expect, test, type Page } from "@playwright/test";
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
  await page.goto(path);
  await page.evaluate((cart) => localStorage.setItem("cart", cart), CART);
  const opener = mobile ? page.locator('[data-slot="mobile-tab-bar"] button') : page.locator('[data-slot="auth-slot"] button');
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
  await page.goto("/en");
  await page.locator('[data-slot="mobile-tab-bar"] button').click();
  const box = await page.getByRole("dialog").boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(320);
});
