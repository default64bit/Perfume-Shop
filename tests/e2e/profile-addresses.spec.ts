import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "./support/test";
import { gotoHydrated, settleAnimations } from "./support/page";
import { openSignedIn, removeTestAccount, seedAddresses } from "./support/profile-session";

// Profile slice 10: the Addresses page and the shared address form. Needs the dev server with
// NUXT_SMS_PROVIDER=mock; the spec signs in through the API and removes its own user and addresses.
const PHONE = "+989125550240";
const DESKTOP = { width: 1440, height: 900 };
const PHONE_VIEW = { width: 390, height: 844 };

test.describe.configure({ mode: "serial" });
test.beforeEach(() => removeTestAccount(PHONE));
test.afterAll(() => removeTestAccount(PHONE));

const prefixOf = (locale: "fa" | "en") => (locale === "en" ? "/en" : "");
const COPY = {
  en: { add: "Add address", saved: "Address saved.", defaultSet: "Default address changed.", removed: "Address removed.", limit: "You can keep up to 10 saved addresses. Remove one to add another.", empty: "No addresses yet", titleNew: "New address", titleEdit: "Edit address", badge: "Default" },
  fa: { add: "افزودن نشانی", saved: "نشانی ذخیره شد.", defaultSet: "نشانی پیش‌فرض تغییر کرد.", removed: "نشانی حذف شد.", limit: "می‌توانید حداکثر ۱۰ نشانی ذخیره کنید. برای افزودن نشانی تازه یکی را حذف کنید.", empty: "هنوز نشانی‌ای ندارید", titleNew: "نشانی جدید", titleEdit: "ویرایش نشانی", badge: "پیش‌فرض" },
};
const axe = async (page: Page, include?: string) => {
  await settleAnimations(page);
  const builder = new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]);
  return (include ? builder.include(include) : builder).analyze();
};

async function openAddresses(page: Page, locale: "fa" | "en") {
  await openSignedIn(page, PHONE, `${prefixOf(locale)}/profile/addresses`);
  await expect(page.locator('[data-slot="profile-nav"]')).toHaveCount(1);
  await expect(page.locator("html")).toHaveAttribute("data-hydrated", "true");
}
/** Reloads the page and waits until the chrome has settled (one navigation set) so clicks land where they look. */
async function reloadAddresses(page: Page, locale: "fa" | "en") {
  await gotoHydrated(page, `${prefixOf(locale)}/profile/addresses`);
  await expect(page.locator('[data-slot="profile-nav"]')).toHaveCount(1);
}
const rows = (page: Page) => page.locator('[data-slot="address-row"]');
const dialog = (page: Page) => page.locator('[data-slot="responsive-dialog"]');
const titles = (page: Page) => rows(page).locator('[data-slot="address-title"]');
const toastWith = (page: Page, text: string) => page.locator("[data-sonner-toast]").filter({ hasText: text });

async function fillForm(page: Page, values: Partial<Record<"label" | "province" | "city" | "postalCode" | "addressText" | "recipientPhone", string>>) {
  for (const [name, value] of Object.entries(values)) {
    if (name === "province") {
      // The searchable select: type to filter, then pick the option.
      await dialog(page).locator('[data-slot="province-select"] input[role="combobox"]').fill(value);
      await page.locator(`[data-slot="province-select-option"][data-key="${value.toLowerCase()}"]`).click();
    } else await dialog(page).locator(`[name="${name}"]`).fill(value);
  }
}
async function addAddress(page: Page, city: string, label = "") {
  await page.locator('[data-slot="address-add"]').first().click();
  await expect(dialog(page)).toBeVisible();
  await fillForm(page, { label, province: "Tehran", city, postalCode: "1234567890", addressText: `${city} street, No. 1`, recipientPhone: "0912 111 2233" });
  await dialog(page).locator('button[data-slot="address-save"]').click();
  await expect(dialog(page)).toHaveCount(0);
}

for (const locale of ["en", "fa"] as const) {
  const copy = COPY[locale];

  for (const [name, viewport] of [["1440 px", DESKTOP], ["390 px", PHONE_VIEW]] as const) {
    test.describe(`Addresses at ${name} (${locale})`, () => {
      test.beforeEach(async ({ page }) => {
        await page.setViewportSize(viewport);
      });

      test("starts empty, adds two addresses (the first becomes the default), then changes the default, edits and removes", async ({ page }) => {
        await openAddresses(page, locale);
        await expect(page.locator("h1")).toHaveText(locale === "en" ? "Addresses" : "نشانی‌ها");
        await expect(page.locator('[data-slot="empty-state"]')).toContainText(copy.empty);
        await expect(rows(page)).toHaveCount(0);

        // The form is a dialog at lg and up and a drawer below.
        await page.locator('[data-slot="address-add"]').click();
        await expect(dialog(page)).toHaveAttribute("data-mode", viewport.width > 1023 ? "dialog" : "drawer");
        await expect(dialog(page).locator("h2")).toHaveText(copy.titleNew);
        await expect(dialog(page).locator('[name="label"]')).toBeFocused();
        await page.keyboard.press("Escape");
        await expect(dialog(page)).toHaveCount(0);

        await addAddress(page, "Vanak", "Home");
        await expect(toastWith(page, copy.saved)).toBeVisible();
        await expect(rows(page)).toHaveCount(1);
        await expect(rows(page).first().locator('[data-slot="address-default-badge"]')).toHaveText(copy.badge);
        await expect(page.locator('[data-slot="empty-state"]')).toHaveCount(0);

        await addAddress(page, "Karaj");
        await expect(rows(page)).toHaveCount(2);
        // Home is the default and first; Karaj (no label) is titled by its city.
        await expect(titles(page)).toHaveText(["Home", "Karaj"]);
        await expect(page.locator('[data-slot="address-default-badge"]')).toHaveCount(1);

        // Choosing Karaj's mark makes it the default and moves it first.
        await rows(page).nth(1).locator("label").click();
        await expect(toastWith(page, copy.defaultSet)).toBeVisible();
        await expect(titles(page)).toHaveText(["Karaj", "Home"]);
        await expect(rows(page).first().locator('[data-slot="address-default-badge"]')).toBeVisible();

        // Edit: prefilled, saved, shown.
        await rows(page).nth(1).locator('[data-slot="address-edit"]').click();
        await expect(dialog(page).locator("h2")).toHaveText(copy.titleEdit);
        await expect(dialog(page).locator('[name="label"]')).toHaveValue("Home");
        await dialog(page).locator('[name="label"]').fill("Office");
        await dialog(page).locator('button[data-slot="address-save"]').click();
        await expect(dialog(page)).toHaveCount(0);
        await expect(titles(page)).toHaveText(["Karaj", "Office"]);

        // Remove the default: no default is left and nothing is promoted.
        await rows(page).first().locator('[data-slot="address-remove"]').click();
        await expect(page.getByRole("alertdialog")).toBeVisible();
        await page.getByRole("alertdialog").locator('[data-slot="address-remove-confirm"]').click();
        await expect(toastWith(page, copy.removed)).toBeVisible();
        await expect(rows(page)).toHaveCount(1);
        await expect(page.locator('[data-slot="address-default-badge"]')).toHaveCount(0);
        await expect(page.locator('input[type="radio"]:checked')).toHaveCount(0);

        // Remove the last one: the empty state returns.
        await rows(page).first().locator('[data-slot="address-remove"]').click();
        await page.getByRole("alertdialog").locator('[data-slot="address-remove-confirm"]').click();
        await expect(page.locator('[data-slot="empty-state"]')).toContainText(copy.empty);
      });

      test("keeps the radio's arrow keys: moving the selection sets the default", async ({ page }) => {
        await openAddresses(page, locale);
        await seedAddresses(page, 3);
        await reloadAddresses(page, locale);
        await expect(rows(page)).toHaveCount(3);
        const radios = page.locator('input[type="radio"]');
        // The first saved address is the default; the rest follow newest first.
        await expect(titles(page)).toHaveText(["City 1", "City 3", "City 2"]);
        await expect(radios.first()).toBeChecked();
        await radios.first().focus();
        await page.keyboard.press("ArrowDown");
        // The selection moved to the next option (City 3), which became the default and moved first.
        await expect(toastWith(page, copy.defaultSet)).toBeVisible();
        await expect(titles(page)).toHaveText(["City 3", "City 2", "City 1"]);
        await expect(radios.first()).toBeChecked();
        await expect(page.locator('[data-slot="address-default-badge"]')).toHaveCount(1);
        await expect(page.locator('input[type="radio"]:checked')).toHaveCount(1);
      });

      test("asks before removing and says past orders keep their details; Cancel keeps the address", async ({ page }) => {
        await openAddresses(page, locale);
        await seedAddresses(page, 2);
        await reloadAddresses(page, locale);
        await rows(page).nth(1).locator('[data-slot="address-remove"]').click();
        const confirm = page.getByRole("alertdialog");
        await expect(confirm).toContainText(locale === "en" ? "Orders you already placed keep their delivery details." : "سفارش‌هایی که قبلاً ثبت کرده‌اید نشانی تحویل خود را نگه می‌دارند.");
        await page.keyboard.press("Escape");
        await expect(confirm).toHaveCount(0);
        await expect(rows(page)).toHaveCount(2);
      });

      test("validates inline like the API and shows the cap message at ten addresses", async ({ page }) => {
        await openAddresses(page, locale);
        await page.locator('[data-slot="address-add"]').click();
        await fillForm(page, { province: "Tehran", city: "Tehran", postalCode: "123", addressText: "x", recipientPhone: "02112345678" });
        await dialog(page).locator('button[data-slot="address-save"]').click();
        await expect(dialog(page).locator('[data-slot="text-field-error"]')).toHaveCount(2);
        await expect(dialog(page).locator('[name="postalCode"]')).toBeFocused();
        await page.keyboard.press("Escape");
        await seedAddresses(page, 10);
        await reloadAddresses(page, locale);
        await expect(rows(page)).toHaveCount(10);
        await page.locator('[data-slot="address-add"]').click();
        await fillForm(page, { province: "Tehran", city: "Tehran", postalCode: "۱۲۳۴۵۶۷۸۹۰", addressText: "Street", recipientPhone: "۰۹۱۲۱۱۱۲۲۳۳" });
        await dialog(page).locator('button[data-slot="address-save"]').click();
        await expect(dialog(page).locator('[data-slot="address-form-error"]')).toHaveText(copy.limit);
        await expect(dialog(page).locator('button[data-slot="address-save"]')).toBeDisabled();
        await expect(rows(page)).toHaveCount(10);
      });

      test("has no axe violations: empty, list, form with errors, removal and dark", async ({ page }) => {
        await openAddresses(page, locale);
        expect((await axe(page)).violations.map((violation) => violation.id), "empty").toEqual([]);
        await seedAddresses(page, 2);
        await reloadAddresses(page, locale);
        await expect(rows(page)).toHaveCount(2);
        expect((await axe(page)).violations.map((violation) => violation.id), "list").toEqual([]);
        await rows(page).first().locator('[data-slot="address-edit"]').click();
        await expect(dialog(page)).toBeVisible();
        await dialog(page).locator('[name="postalCode"]').fill("12");
        await dialog(page).locator('button[data-slot="address-save"]').click();
        await expect(dialog(page).locator('[data-slot="text-field-error"]')).toBeVisible();
        expect((await axe(page, '[data-slot="responsive-dialog"]')).violations.map((violation) => violation.id), "form").toEqual([]);
        await page.keyboard.press("Escape");
        await expect(dialog(page)).toHaveCount(0);
        await rows(page).first().locator('[data-slot="address-remove"]').click();
        await expect(page.getByRole("alertdialog")).toBeVisible();
        expect((await axe(page, '[role="alertdialog"]')).violations.map((violation) => violation.id), "removal").toEqual([]);
        await page.keyboard.press("Escape");
        // Let the closing animation finish: axe would otherwise judge half-faded colours.
        await expect(page.getByRole("alertdialog")).toHaveCount(0);
        await page.evaluate(() => {
          localStorage.setItem("color-mode", "dark");
          document.documentElement.classList.add("dark");
        });
        const dark = (await axe(page)).violations;
        expect(dark.map((violation) => `${violation.id}: ${violation.nodes.map((node) => node.target.join(" ")).join(", ")}`), "dark").toEqual([]);
      });
    });
  }
}

test("a guest cannot read addresses", async ({ page }) => {
  await page.goto("/");
  const origin = new URL(page.url()).origin;
  const response = await page.request.get(`${origin}/api/v1/me/addresses`);
  expect(response.status()).toBe(401);
});
