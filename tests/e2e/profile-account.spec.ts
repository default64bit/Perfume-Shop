import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "./support/test";
import { gotoHydrated, settleAnimations } from "./support/page";
import { insertTestUser, openSignedIn, phoneInDatabase, removeTestAccount } from "./support/profile-session";

// Profile slice 6: the Account page (names form, read-only phone). Needs the dev server with
// NUXT_SMS_PROVIDER=mock; the spec signs in through the API and removes its own user.
const PHONE = "+989125550231";
const DESKTOP = { width: 1440, height: 900 };
const PHONE_VIEW = { width: 390, height: 844 };

test.describe.configure({ mode: "serial" });
// A phone change leaves the account under NEW_PHONE; HOLDER_PHONE is a second, registered account.
const NEW_PHONE = "+989125550232";
const HOLDER_PHONE = "+989125550233";
const removeAll = async () => {
  for (const phone of [PHONE, NEW_PHONE, HOLDER_PHONE]) await removeTestAccount(phone);
};
test.beforeEach(removeAll);
test.afterAll(removeAll);

const prefixOf = (locale: "fa" | "en") => (locale === "en" ? "/en" : "");
const COPY = {
  en: { title: "Account", given: "Given name", family: "Family name", phone: "Phone", change: "Change", save: "Save", saved: "Your name was saved.", digits: "0912 555 0231", required: "This field is required.", failedLoad: "We couldn't load this section." },
  fa: { title: "حساب کاربری", given: "نام", family: "نام خانوادگی", phone: "شماره تلفن", change: "تغییر", save: "ذخیره", saved: "نام شما ذخیره شد.", digits: "۰۹۱۲ ۵۵۵ ۰۲۳۱", required: "این فیلد الزامی است.", failedLoad: "بارگذاری این بخش انجام نشد." },
};
const axe = async (page: Page) => {
  await settleAnimations(page);
  return new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
};

async function openAccount(page: Page, locale: "fa" | "en") {
  await openSignedIn(page, PHONE, `${prefixOf(locale)}/profile`);
  await expect(page.locator('[data-slot="account-form"]')).toBeVisible();
  // The form hydrates after it paints; typing before that is lost.
  await expect(page.locator("html")).toHaveAttribute("data-hydrated", "true");
}
const field = (page: Page, name: string) => page.locator(`input[name="${name}"]`);
const save = (page: Page) => page.locator('button[data-slot="account-save"]');
const sessionOf = (page: Page) => page.evaluate(() => fetch("/api/v1/auth/session").then((response) => response.json()));
async function fillNames(page: Page, given: string, family: string) {
  await field(page, "givenName").fill(given);
  await field(page, "familyName").fill(family);
  await expect(field(page, "familyName")).toHaveValue(family);
}

for (const locale of ["en", "fa"] as const) {
  const copy = COPY[locale];
  const prefix = prefixOf(locale);

  for (const [name, viewport] of [["1440 px", DESKTOP], ["390 px", PHONE_VIEW]] as const) {
    test.describe(`Account at ${name} (${locale})`, () => {
      test.beforeEach(async ({ page }) => {
        await page.setViewportSize(viewport);
      });

      test("shows the heading with no subtitle, empty names for a new account, the phone read-only and no Telephone field", async ({ page }) => {
        await openAccount(page, locale);
        await expect(page.locator("h1")).toHaveText(copy.title);
        await expect(page.locator('[data-slot="profile-helper"]')).toHaveCount(0);
        await expect(page.getByLabel(copy.given, { exact: true })).toHaveValue("");
        await expect(page.getByLabel(copy.family, { exact: true })).toHaveValue("");
        const phone = field(page, "phone");
        await expect(phone).toHaveValue(copy.digits);
        await expect(phone).toHaveAttribute("readonly", "");
        await expect(phone).toHaveAttribute("dir", "ltr");
        await expect(page.getByRole("button", { name: locale === "en" ? "Change phone number" : "تغییر شماره تلفن" })).toBeVisible();
        await expect(page.locator("form input")).toHaveCount(3);
        await expect(page.getByText(/Telephone|Optional/)).toHaveCount(0);
        await expect(save(page)).toBeDisabled();
      });

      test("keeps the Change action apart from the digits", async ({ page }) => {
        await openAccount(page, locale);
        const input = field(page, "phone");
        const style = await input.evaluate((node) => {
          const css = getComputedStyle(node);
          return { align: css.textAlign, left: parseFloat(css.paddingLeft), right: parseFloat(css.paddingRight), dir: css.direction };
        });
        expect(style.dir).toBe("ltr");
        // The button sits at the page's inline-end: right in English (room reserved on the right), left in Persian.
        const button = (await page.locator('button[data-slot="change-phone"]').boundingBox())!;
        const box = (await input.boundingBox())!;
        if (locale === "en") {
          expect(style.right).toBeGreaterThanOrEqual(90);
          expect(button.x + button.width / 2).toBeGreaterThan(box.x + box.width / 2);
        } else {
          expect(style.align).toBe("right");
          expect(style.left).toBeGreaterThanOrEqual(90);
          expect(button.x + button.width / 2).toBeLessThan(box.x + box.width / 2);
        }
      });

      test("saves the names, toasts, keeps them after a reload and updates the session without a reload", async ({ page }) => {
        await openAccount(page, locale);
        await page.evaluate(() => ((window as unknown as { __noReload: boolean }).__noReload = true));
        await fillNames(page, "  سارا ", "احمدی   نیا");
        await expect(save(page)).toBeEnabled();
        await save(page).click();
        await expect(page.locator("[data-sonner-toast]").filter({ hasText: copy.saved })).toBeVisible();
        await expect(save(page)).toBeDisabled();
        await expect(page.getByLabel(copy.given, { exact: true })).toHaveValue("سارا");
        await expect(page.getByLabel(copy.family, { exact: true })).toHaveValue("احمدی نیا");
        expect(await page.evaluate(() => (window as unknown as { __noReload?: boolean }).__noReload)).toBe(true);
        expect(await sessionOf(page)).toMatchObject({ user: { givenName: "سارا", familyName: "احمدی نیا" } });
        if (viewport.width > 1023) await expect(page.locator('[data-slot="auth-slot"] button[aria-haspopup="menu"]')).toHaveText("س");
        await gotoHydrated(page, `${prefix}/profile`);
        await expect(page.getByLabel(copy.given, { exact: true })).toHaveValue("سارا");
        await expect(page.getByLabel(copy.family, { exact: true })).toHaveValue("احمدی نیا");
      });

      test("shows a field error after the field is left, and Save stays off until the form is valid and changed", async ({ page }) => {
        await openAccount(page, locale);
        await fillNames(page, "Sara", "Ahmadi");
        await save(page).click();
        await expect(save(page)).toBeDisabled();
        await field(page, "givenName").fill("");
        await expect(save(page)).toBeDisabled();
        await field(page, "familyName").focus();
        await expect(page.locator('[data-slot="text-field-error"]')).toHaveText(copy.required);
        await expect(field(page, "givenName")).toHaveAttribute("aria-invalid", "true");
        await field(page, "givenName").fill("Sara");
        await expect(page.locator('[data-slot="text-field-error"]')).toHaveCount(0);
        await expect(save(page)).toBeDisabled();
        await field(page, "givenName").fill("Sarah");
        await expect(save(page)).toBeEnabled();
      });

      test("opens the sign-in dialog with the save as the intent when the session has ended, saving nothing", async ({ page }) => {
        await openAccount(page, locale);
        await page.route("**/api/v1/me/account", (route) =>
          route.request().method() === "PATCH"
            ? route.fulfill({ status: 401, contentType: "application/json", body: JSON.stringify({ statusCode: 401, statusMessage: "Unauthorized", data: { code: "unauthenticated" } }) })
            : route.continue(),
        );
        await fillNames(page, "Sara", "Ahmadi");
        await save(page).click();
        const dialog = page.getByRole("dialog");
        await expect(dialog).toBeVisible();
        await expect(dialog.locator('[data-slot="intent-context"]')).toBeVisible();
        // Nothing was saved, and what was typed is still on the page behind the dialog.
        await page.unroute("**/api/v1/me/account");
        await expect(field(page, "givenName")).toHaveValue("Sara");
      });

      test("has no axe violations in light and dark, with an error showing", async ({ page }) => {
        await openAccount(page, locale);
        expect((await axe(page)).violations.map((violation) => violation.id)).toEqual([]);
        await fillNames(page, "Sara", "");
        await field(page, "givenName").focus();
        await expect(page.locator('[data-slot="text-field-error"]')).toBeVisible();
        expect((await axe(page)).violations.map((violation) => violation.id)).toEqual([]);
        await page.evaluate(() => {
          localStorage.setItem("color-mode", "dark");
          document.documentElement.classList.add("dark");
        });
        expect((await axe(page)).violations.map((violation) => violation.id)).toEqual([]);
      });
    });
  }

  for (const [name, viewport] of [["1440 px", DESKTOP], ["390 px", PHONE_VIEW]] as const) {
    test.describe(`Phone change at ${name} (${locale})`, () => {
      test.beforeEach(async ({ page }) => {
        await page.setViewportSize(viewport);
      });
      const change = (page: Page) => page.locator('button[data-slot="change-phone"]');
      const dialog = (page: Page) => page.locator('[data-slot="responsive-dialog"]');
      const newPhoneField = (page: Page) => dialog(page).locator('input[name="phone"]');

      async function openChange(page: Page) {
        await openAccount(page, locale);
        await change(page).click();
        await expect(dialog(page)).toBeVisible();
        await expect(dialog(page)).toHaveAttribute("data-mode", viewport.width > 1023 ? "dialog" : "drawer");
        await expect(newPhoneField(page)).toBeFocused();
      }

      test("changes the number with the mock SMS code, closes, shows the new number, thanks the person and returns focus to Change", async ({ page }) => {
        await openChange(page);
        // The account's own number is refused as soon as it is typed.
        await newPhoneField(page).fill("0912 555 0231");
        await expect(dialog(page).locator('[data-slot="text-field-error"]')).toBeVisible();
        await expect(dialog(page).locator('button[data-slot="phone-change-send"]')).toBeDisabled();
        await newPhoneField(page).fill("0912 555 0232");
        await expect(dialog(page).locator('[data-slot="text-field-error"]')).toHaveCount(0);
        await dialog(page).locator('button[data-slot="phone-change-send"]').click();
        // Test mode fills the five boxes; nothing is submitted until the person confirms.
        await expect(dialog(page).locator('[data-slot="otp-box"]')).toHaveCount(5);
        await expect(dialog(page).locator('[data-slot="test-mode-notice"]')).toBeVisible();
        expect(await phoneInDatabase([PHONE, NEW_PHONE])).toBe(PHONE);
        await dialog(page).locator('button[data-slot="phone-change-verify"]').click();
        await expect(dialog(page)).toHaveCount(0);
        await expect(page.locator("[data-sonner-toast]").filter({ hasText: locale === "en" ? "Your phone number was changed." : "شمارهٔ تلفن شما تغییر کرد." })).toBeVisible();
        await expect(field(page, "phone")).toHaveValue(locale === "en" ? "0912 555 0232" : "۰۹۱۲ ۵۵۵ ۰۲۳۲");
        await expect(change(page)).toBeFocused();
        expect(await phoneInDatabase([PHONE, NEW_PHONE])).toBe(NEW_PHONE);
        // This session survives the change.
        expect(await sessionOf(page)).toMatchObject({ loggedIn: true });
      });

      test("Escape closes the dialog without changing anything and the next opening starts again", async ({ page }) => {
        await openChange(page);
        await newPhoneField(page).fill("0912 555 0232");
        await dialog(page).locator('button[data-slot="phone-change-send"]').click();
        await expect(dialog(page).locator('[data-slot="otp-box"]')).toHaveCount(5);
        await page.keyboard.press("Escape");
        await expect(dialog(page)).toHaveCount(0);
        await expect(change(page)).toBeFocused();
        expect(await phoneInDatabase([PHONE, NEW_PHONE])).toBe(PHONE);
        await expect(field(page, "phone")).toHaveValue(COPY[locale].digits);
        await change(page).click();
        await expect(newPhoneField(page)).toHaveValue("");
      });

      test("says a number is taken only after the right code, and changes nothing", async ({ page }) => {
        await insertTestUser(HOLDER_PHONE);
        await openChange(page);
        await newPhoneField(page).fill("0912 555 0233");
        await dialog(page).locator('button[data-slot="phone-change-send"]').click();
        // Nothing was said before: the request step answered like for any other number.
        await expect(dialog(page).locator('[data-slot="otp-box"]')).toHaveCount(5);
        await expect(dialog(page).locator('[data-slot="phone-change-state"]')).toHaveCount(0);
        await dialog(page).locator('button[data-slot="phone-change-verify"]').click();
        await expect(dialog(page).locator('[data-slot="phone-change-state"]')).toHaveAttribute("data-state", "in_use");
        expect(await phoneInDatabase([PHONE])).toBe(PHONE); // the account keeps its own number
        await expect(dialog(page).locator('button[data-slot="phone-change-different"]')).toBeVisible();
      });

      test("has no axe violations in the steps of the dialog", async ({ page }) => {
        await openChange(page);
        const violations = async () => (await new AxeBuilder({ page }).include('[data-slot="responsive-dialog"]').withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze()).violations.map((violation) => violation.id);
        expect(await violations()).toEqual([]);
        await newPhoneField(page).fill("0912 555 0231");
        await expect(dialog(page).locator('[data-slot="text-field-error"]')).toBeVisible();
        expect(await violations()).toEqual([]);
        await newPhoneField(page).fill("0912 555 0232");
        await dialog(page).locator('button[data-slot="phone-change-send"]').click();
        await expect(dialog(page).locator('[data-slot="otp-box"]')).toHaveCount(5);
        expect(await violations()).toEqual([]);
        await page.evaluate(() => {
          localStorage.setItem("color-mode", "dark");
          document.documentElement.classList.add("dark");
        });
        expect(await violations()).toEqual([]);
      });
    });
  }

  test.describe(`Account loading and failure (${locale})`, () => {
    test.beforeEach(async ({ page }) => {
      await page.setViewportSize(DESKTOP);
    });

    test("keeps the shell, shows an inline Retry when the account cannot be read, and recovers", async ({ page }) => {
      await openSignedIn(page, PHONE, `${prefix}/profile/wallet`);
      await expect(page.locator("h1")).toBeVisible();
      let failing = true;
      await page.route("**/api/v1/me/account", (route) => (failing ? route.fulfill({ status: 500, contentType: "application/json", body: "{}" }) : route.continue()));
      await expect(page.locator('[data-slot="profile-nav"]')).toHaveCount(1);
      await page.locator('[data-slot="profile-nav"] a[data-section="account"]').click();
      await expect(page.locator('[data-slot="profile-error"]')).toContainText(copy.failedLoad);
      await expect(page.locator("h1")).toHaveText(copy.title);
      await expect(page.locator('[data-slot="profile-nav"]')).toBeVisible();
      failing = false;
      await page.locator('button[data-slot="profile-retry"]').click();
      await expect(page.locator('[data-slot="account-form"]')).toBeVisible();
      await expect(page.locator('[data-slot="profile-error"]')).toHaveCount(0);
    });

    test("shows the skeleton in the form's place until the account arrives", async ({ page }) => {
      await openSignedIn(page, PHONE, `${prefix}/profile/wallet`);
      await expect(page.locator('[data-slot="profile-nav"]')).toHaveCount(1);
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      await page.route("**/api/v1/me/account", async (route) => {
        await gate;
        await route.continue();
      });
      await page.locator('[data-slot="profile-nav"] a[data-section="account"]').click();
      const skeleton = page.locator('[data-slot="account-skeleton"]');
      await expect(skeleton).toBeVisible();
      await expect(page.locator('main p[role="status"]')).toContainText(locale === "en" ? "Loading" : "در حال بارگذاری");
      const before = (await skeleton.locator("> div").first().boundingBox())!;
      release();
      await expect(page.locator('[data-slot="account-form"]')).toBeVisible();
      const after = (await page.locator('[data-slot="account-form"] > div').first().boundingBox())!;
      // The card keeps its size when the account arrives (no layout jump).
      expect(Math.abs(after.height - before.height)).toBeLessThan(8);
      expect(Math.abs(after.width - before.width)).toBeLessThan(2);
    });
  });
}
