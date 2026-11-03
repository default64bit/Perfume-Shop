import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import type { Locator, Page } from "@playwright/test";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// The admin Shop content page with its Contact tab through the real server (admin-shop-content spec, "Page, tabs
// and unsaved edits", "Saving, last editor and stale saves", "Contact tab"): the guard, editing and saving every
// field and both link lists, duplicate labels, client validation, the dirty dot and discard guard, a stale save that
// keeps the typed text, the load states, and axe in both locales, both colour schemes and two screen sizes. The
// contact record is one shared row, so each test starts from an empty record and the run restores the original.
// The Contact tab is covered here; the About, FAQ and Messages tabs have their own specs. Colour contrast
// is left out of the scans like the other admin specs (the admin surface keeps the stock shadcn tokens).
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial", timeout: 90_000 });

let editor: AdminAccount;
let outsider: AdminAccount;
let pool: pg.Pool;
let original: { contact: Record<string, unknown> | undefined; links: Record<string, unknown>[] };

const SAME_ORIGIN = { "sec-fetch-site": "same-origin" };
const origin = () => new URL(process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000").origin;
const CONTACT_API = "/api/v1/admin/shop-content/contact";
const PATH = "/en/admin/shop-content";

const resetContact = async () => {
  await pool.query("DELETE FROM shop_contact_links");
  await pool.query(
    "UPDATE shop_contact SET support_phone = NULL, support_email = NULL, business_hours_fa = NULL, business_hours_en = NULL, physical_address_fa = NULL, physical_address_en = NULL, maps_url = NULL, updated_by = NULL, updated_at = now() WHERE id = 1",
  );
};

test.beforeAll(async () => {
  editor = await createAdminAccount("+989125550411", { permissions: ["manage-shop-content"] });
  outsider = await createAdminAccount("+989125550412", { permissions: ["view-orders"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  // A kept account (audit events reference it) may still carry a name from another spec; "Last changed by" shows the phone only without one.
  await pool.query("UPDATE users SET given_name = NULL, family_name = NULL WHERE phone_e164 = $1", [editor.phone]);
  original = {
    contact: (await pool.query("SELECT * FROM shop_contact WHERE id = 1")).rows[0],
    links: (await pool.query('SELECT "group", platform, url, position FROM shop_contact_links ORDER BY "group", position')).rows,
  };
});
test.afterAll(async () => {
  if (original?.contact) {
    const c = original.contact;
    await pool.query("DELETE FROM shop_contact_links");
    await pool.query(
      "UPDATE shop_contact SET support_phone = $1, support_email = $2, business_hours_fa = $3, business_hours_en = $4, physical_address_fa = $5, physical_address_en = $6, maps_url = $7, updated_at = $8, updated_by = NULL WHERE id = 1",
      [c.support_phone, c.support_email, c.business_hours_fa, c.business_hours_en, c.physical_address_fa, c.physical_address_en, c.maps_url, c.updated_at],
    );
    for (const link of original.links) await pool.query('INSERT INTO shop_contact_links ("group", platform, url, position) VALUES ($1, $2, $3, $4)', [link.group, link.platform, link.url, link.position]);
  }
  await pool?.end();
  for (const account of [editor, outsider]) await account?.cleanup();
});
test.beforeEach(() => resetContact());

const tab = (page: Page) => page.locator('[data-slot="contact-tab"]');
const field = (page: Page, id: string) => page.locator(`#contact-${id}`);
const saveButton = (page: Page) => tab(page).locator('button[type="submit"]');
const card = (page: Page, id: string) => page.locator(`[data-slot="contact-card-${id}"]`);
const toastText = (page: Page, text: string) => page.locator("[data-sonner-toast]").filter({ hasText: text });
const open = async (page: Page, path = `${PATH}?tab=contact`) => {
  await gotoHydrated(page, path);
  await expect(page.locator("h1")).toBeVisible();
  await expect(page.locator('[data-slot="contact-skeleton"]')).toHaveCount(0);
  await expect(page.locator("#contact-email")).toBeVisible();
};
const addLink = async (page: Page, group: "messaging" | "social", platform: string, url: string) => {
  const list = card(page, group);
  await list.locator('[data-slot="add-link"]').click();
  const index = (await list.locator('[data-slot="link-row"]').count()) - 1;
  await field(page, `${group}Links-${index}-platform`).fill(platform);
  await field(page, `${group}Links-${index}-url`).fill(url);
};
const hasFocus = (locator: Locator) => locator.evaluate((element) => element === document.activeElement);

test.describe("guard", () => {
  test("a guest gets 401 and an admin without the key 403 from the contact API, always private no-store", async ({ page, request }) => {
    const guest = await request.get(`${origin()}${CONTACT_API}`);
    expect([guest.status(), guest.headers()["cache-control"]]).toEqual([401, "private, no-store"]);
    await outsider.signIn(page);
    await gotoHydrated(page, "/en");
    const get = await page.request.get(`${origin()}${CONTACT_API}`);
    const put = await page.request.fetch(`${origin()}${CONTACT_API}`, { method: "PUT", headers: { "content-type": "application/json", ...SAME_ORIGIN }, data: {} });
    expect([get.status(), put.status()]).toEqual([403, 403]);
    expect(get.headers()["cache-control"]).toBe("private, no-store");
  });

  test("an admin without manage-shop-content gets the admin 404 for the page", async ({ page }) => {
    await outsider.signIn(page);
    const response = await page.goto(PATH);
    expect(response?.status()).toBe(404);
  });
});

test.describe("page and tabs", () => {
  test("shows the Shop content title and the About, Contact, FAQ and Messages tabs, in the URL, with no placeholder tabs", async ({ page }) => {
    await editor.signIn(page);
    await open(page);
    await expect(page.locator("h1")).toHaveText("Shop content");
    const tabs = page.getByRole("tab");
    await expect(tabs).toHaveCount(4);
    await expect(tabs.first()).toHaveText("About");
    await expect(tabs.nth(1)).toHaveText("Contact");
    await expect(tabs.nth(1)).toHaveAttribute("aria-selected", "true");
    await expect(tabs.nth(2)).toHaveText("FAQ");
    await expect(tabs.nth(3)).toHaveText("Messages");
    await expect(page.getByRole("tab", { name: /Policies/ })).toHaveCount(0);
  });

  test("an unknown tab in the URL, and a bare URL, open About, the first tab", async ({ page }) => {
    await editor.signIn(page);
    await gotoHydrated(page, `${PATH}?tab=nope`);
    await expect(page.getByRole("tab", { name: "About" })).toHaveAttribute("aria-selected", "true");
    await gotoHydrated(page, PATH);
    await expect(page.getByRole("tab", { name: "About" })).toHaveAttribute("aria-selected", "true");
  });

  test("the View page links open the Persian and English Contact pages in a new tab", async ({ page }) => {
    await editor.signIn(page);
    await open(page);
    const fa = tab(page).locator('[data-slot="view-page-fa"]');
    const en = tab(page).locator('[data-slot="view-page-en"]');
    await expect([await fa.getAttribute("href"), await fa.getAttribute("target"), await fa.getAttribute("rel")]).toEqual(["/contact", "_blank", "noopener noreferrer"]);
    await expect([await en.getAttribute("href"), await en.getAttribute("target")]).toEqual(["/en/contact", "_blank"]);
  });

  test("the cards follow the public stacking order, with Persian first and English beside it", async ({ page }) => {
    await editor.signIn(page);
    await open(page);
    const slots = await tab(page).locator('[data-slot^="contact-card-"]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-slot")));
    expect(slots).toEqual(["contact-card-email-phone", "contact-card-hours", "contact-card-address", "contact-card-messaging", "contact-card-social"]);
    await expect(field(page, "hoursFa")).toHaveAttribute("dir", "rtl");
    await expect(field(page, "hoursEn")).toHaveAttribute("dir", "ltr");
    await expect(field(page, "addressFa")).toHaveAttribute("dir", "rtl");
    await expect(field(page, "addressEn")).toHaveAttribute("dir", "ltr");
    for (const id of ["email", "phone", "mapsUrl"]) await expect(field(page, id)).toHaveAttribute("dir", "ltr");
    const [fa, en] = await Promise.all([field(page, "hoursFa").boundingBox(), field(page, "hoursEn").boundingBox()]);
    expect(Math.abs(fa!.y - en!.y)).toBeLessThan(2);
  });
});

test.describe("loading", () => {
  test("shows a skeleton while loading", async ({ page }) => {
    await editor.signIn(page);
    await page.route(`**${CONTACT_API}`, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await route.continue();
    });
    await gotoHydrated(page, `${PATH}?tab=contact`);
    await expect(page.locator('[data-slot="contact-skeleton"]')).toBeVisible();
    await expect(field(page, "email")).toBeVisible();
  });

  test("shows an error block with Retry when the load fails, then the form once it works", async ({ page }) => {
    await editor.signIn(page);
    await page.route(`**${CONTACT_API}`, (route) => route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ statusCode: 500, data: { code: "internal_error" } }) }));
    await gotoHydrated(page, `${PATH}?tab=contact`);
    await expect(page.locator('[data-slot="contact-error"]')).toBeVisible();
    await page.unroute(`**${CONTACT_API}`);
    await page.locator('[data-slot="contact-error"]').getByRole("button", { name: "Try again" }).click();
    await expect(field(page, "email")).toBeVisible();
  });
});

test.describe("editing and saving", () => {
  test("Save is disabled until something changes, then saves every field and both link lists and shows the result", async ({ page }) => {
    await editor.signIn(page);
    await open(page);
    await expect(saveButton(page)).toBeDisabled();
    await expect(tab(page).locator('[data-slot="status-badge"]')).toContainText("Not configured");

    await field(page, "email").fill("hello@shop.example");
    await field(page, "phone").fill("+98 21 1234 5678");
    await field(page, "hoursFa").fill("شنبه تا پنج‌شنبه\n۹ تا ۱۷");
    await field(page, "hoursEn").fill("Sat to Thu\n9 to 17");
    await field(page, "addressFa").fill("تهران، خیابان ولیعصر");
    await field(page, "addressEn").fill("Valiasr St, Tehran");
    await field(page, "mapsUrl").fill("https://maps.example/p/1");
    await addLink(page, "messaging", "WhatsApp", "https://wa.me/989121234567");
    await addLink(page, "messaging", "Telegram", "https://t.me/shop");
    await addLink(page, "social", "Instagram", "https://instagram.com/shop");
    await expect(saveButton(page)).toBeEnabled();
    await saveButton(page).click();

    await expect(toastText(page, "Contact details saved")).toBeVisible();
    await expect(tab(page).locator('[data-slot="status-badge"]')).toHaveText("Configured");
    await expect(saveButton(page)).toBeDisabled();
    await expect(tab(page).locator('[data-slot="last-changed"]')).toContainText("Last changed by +989125550411");

    const stored = (await pool.query("SELECT * FROM shop_contact WHERE id = 1")).rows[0];
    expect(stored).toMatchObject({
      support_email: "hello@shop.example",
      support_phone: "+98 21 1234 5678",
      business_hours_fa: "شنبه تا پنج‌شنبه\n۹ تا ۱۷",
      business_hours_en: "Sat to Thu\n9 to 17",
      physical_address_fa: "تهران، خیابان ولیعصر",
      physical_address_en: "Valiasr St, Tehran",
      maps_url: "https://maps.example/p/1",
    });
    const links = (await pool.query('SELECT "group", platform, url FROM shop_contact_links ORDER BY "group", position')).rows;
    expect(links).toEqual([
      { group: "messaging", platform: "WhatsApp", url: "https://wa.me/989121234567" },
      { group: "messaging", platform: "Telegram", url: "https://t.me/shop" },
      { group: "social", platform: "Instagram", url: "https://instagram.com/shop" },
    ]);

    // Reloading the page shows exactly what was saved, in the saved order.
    await open(page);
    await expect(field(page, "email")).toHaveValue("hello@shop.example");
    await expect(field(page, "hoursFa")).toHaveValue("شنبه تا پنج‌شنبه\n۹ تا ۱۷");
    await expect(card(page, "messaging").locator('[data-slot="link-row"]').first().getByLabel("Platform label")).toHaveValue("WhatsApp");
    await expect(saveButton(page)).toBeDisabled();

    // The public site-info feed serves them (a short shared cache can still hold the old copy, so ask with a fresh URL).
    const info = await (await page.request.get(`${origin()}/api/v1/public/site-info?cb=${Date.now()}`)).json();
    expect(info.contact).toMatchObject({ email: "hello@shop.example", phone: "+98 21 1234 5678", mapsUrl: "https://maps.example/p/1" });
  });

  test("moves and removes link rows, and the saved order is the order shown", async ({ page }) => {
    await editor.signIn(page);
    await open(page);
    await addLink(page, "social", "A", "https://a.example");
    await addLink(page, "social", "B", "https://b.example");
    await addLink(page, "social", "C", "https://c.example");
    const rows = card(page, "social").locator('[data-slot="link-row"]');
    await rows.nth(2).getByRole("button", { name: "Move link 3 up" }).click();
    await rows.nth(0).getByRole("button", { name: "Move link 1 down" }).click();
    await rows.nth(1).getByRole("button", { name: "Remove link 2" }).click();
    await expect(rows).toHaveCount(2);
    await saveButton(page).click();
    await expect(toastText(page, "Contact details saved")).toBeVisible();
    const platforms = (await pool.query('SELECT platform FROM shop_contact_links WHERE "group" = \'social\' ORDER BY position')).rows.map((row) => row.platform);
    expect(platforms).toEqual(["C", "B"]);
  });

  test("the first row cannot move up, the last cannot move down, and Add is off at the limit", async ({ page }) => {
    await editor.signIn(page);
    await open(page);
    for (let n = 1; n <= 6; n++) await addLink(page, "messaging", `P${n}`, `https://p${n}.example`);
    const list = card(page, "messaging");
    await expect(list.getByRole("button", { name: "Add link" })).toBeDisabled();
    await expect(list.getByRole("button", { name: "Move link 1 up" })).toBeDisabled();
    await expect(list.getByRole("button", { name: "Move link 6 down" })).toBeDisabled();
    await expect(list).toContainText("6 of 6");
  });

  test("clearing everything is a valid save that turns the badge to Not configured", async ({ page }) => {
    await pool.query("UPDATE shop_contact SET support_email = 'a@b.co', support_phone = '02112345', updated_at = now() WHERE id = 1");
    await pool.query("INSERT INTO shop_contact_links (\"group\", platform, url, position) VALUES ('social', 'X', 'https://x.example', 0)");
    await editor.signIn(page);
    await open(page);
    await expect(tab(page).locator('[data-slot="status-badge"]')).toHaveText("Configured");
    await field(page, "email").fill("");
    await field(page, "phone").fill("");
    await card(page, "social").getByRole("button", { name: "Remove link 1" }).click();
    await saveButton(page).click();
    await expect(toastText(page, "Contact details saved")).toBeVisible();
    await expect(tab(page).locator('[data-slot="status-badge"]')).toContainText("Not configured");
  });

  test("saving disables the fields while it runs and shows Saving", async ({ page }) => {
    await editor.signIn(page);
    await open(page);
    await page.route(`**${CONTACT_API}`, async (route) => {
      if (route.request().method() !== "PUT") return route.continue();
      await new Promise((resolve) => setTimeout(resolve, 1200));
      await route.continue();
    });
    await field(page, "email").fill("slow@shop.example");
    await saveButton(page).click();
    await expect(tab(page).getByRole("button", { name: "Saving…" })).toBeDisabled();
    await expect(field(page, "email")).toBeDisabled();
    await expect(toastText(page, "Contact details saved")).toBeVisible();
    await expect(field(page, "email")).toBeEnabled();
  });
});

test.describe("validation", () => {
  test("shows each error under its field, focuses the first invalid one and saves nothing", async ({ page }) => {
    await editor.signIn(page);
    await open(page);
    await field(page, "email").fill("not-an-email");
    await field(page, "phone").fill("12");
    await field(page, "mapsUrl").fill("ftp://maps.example");
    await saveButton(page).click();
    await expect(page.locator("#contact-email-error")).toHaveText("Enter a valid email address.");
    await expect(page.locator("#contact-phone-error")).toBeVisible();
    await expect(page.locator("#contact-mapsUrl-error")).toHaveText(/web address/);
    await expect(field(page, "email")).toHaveAttribute("aria-invalid", "true");
    expect(await hasFocus(field(page, "email"))).toBe(true);
    await expect(toastText(page, "Some fields need attention.")).toBeVisible();
    expect((await pool.query("SELECT support_email FROM shop_contact WHERE id = 1")).rows[0].support_email).toBeNull();

    // Once Save was tried the form validates live: a fixed field stops being flagged.
    await field(page, "email").fill("fixed@shop.example");
    await expect(page.locator("#contact-email-error")).toHaveCount(0);
    await expect(page.locator("#contact-phone-error")).toBeVisible();
  });

  test("a link row needs a label and a full web address", async ({ page }) => {
    await editor.signIn(page);
    await open(page);
    await card(page, "social").getByRole("button", { name: "Add link" }).click();
    await saveButton(page).click();
    await expect(page.locator("#contact-socialLinks-0-platform-error")).toHaveText("This field is required.");
    await expect(page.locator("#contact-socialLinks-0-url-error")).toHaveText("This field is required.");
    expect(await hasFocus(page.locator("#contact-socialLinks-0-platform"))).toBe(true);
    await page.locator("#contact-socialLinks-0-platform").fill("X");
    await page.locator("#contact-socialLinks-0-url").fill("javascript:alert(1)");
    await expect(page.locator("#contact-socialLinks-0-url-error")).toHaveText(/web address/);
  });

  test("rejects platform labels that differ only in case, on the later row, and saves nothing", async ({ page }) => {
    await editor.signIn(page);
    await open(page);
    await addLink(page, "social", "Instagram", "https://instagram.com/a");
    await addLink(page, "social", "instagram", "https://instagram.com/b");
    await saveButton(page).click();
    await expect(page.locator("#contact-socialLinks-1-platform-error")).toHaveText("This label is already used in this list.");
    await expect(page.locator("#contact-socialLinks-0-platform-error")).toHaveCount(0);
    expect(await hasFocus(page.locator("#contact-socialLinks-1-platform"))).toBe(true);
    expect((await pool.query("SELECT 1 FROM shop_contact_links")).rowCount).toBe(0);
    // The same label in the other group is fine.
    await page.locator("#contact-socialLinks-1-platform").fill("Instagram 2");
    await addLink(page, "messaging", "Instagram", "https://instagram.com/c");
    await saveButton(page).click();
    await expect(toastText(page, "Contact details saved")).toBeVisible();
  });

  test("shows the limits of the fields from the shared schema", async ({ page }) => {
    await editor.signIn(page);
    await open(page);
    await field(page, "hoursEn").fill("x".repeat(301));
    await field(page, "email").fill(`${"a".repeat(116)}@b.co`);
    await saveButton(page).click();
    await expect(page.locator("#contact-hoursEn-error")).toContainText("300");
    await expect(page.locator("#contact-email-error")).toContainText("120");
  });
});

test.describe("unsaved edits", () => {
  test("a dot appears on the tab while edits are unsaved and goes away on save or when they are reverted", async ({ page }) => {
    await editor.signIn(page);
    await open(page);
    const dot = page.locator('[data-slot="tab-contact"] [data-slot="dirty-dot"]');
    await expect(dot).toHaveCount(0);
    await field(page, "email").fill("x@shop.example");
    await expect(dot).toBeVisible();
    await expect(page.getByRole("tab", { name: /Unsaved changes/ })).toBeVisible();
    await field(page, "email").fill("");
    await expect(dot).toHaveCount(0);
    await field(page, "email").fill("x@shop.example");
    await saveButton(page).click();
    await expect(toastText(page, "Contact details saved")).toBeVisible();
    await expect(dot).toHaveCount(0);
  });

  test("leaving with unsaved edits asks first: Keep editing stays with the text, Discard leaves", async ({ page }) => {
    await editor.signIn(page);
    await open(page);
    await field(page, "email").fill("keep@shop.example");
    const away = page.locator('a[href="/en/admin"]').first();
    await away.click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: "Keep editing" }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(/\/en\/admin\/shop-content/);
    await expect(field(page, "email")).toHaveValue("keep@shop.example");

    await away.click();
    await dialog.getByRole("button", { name: "Discard" }).click();
    await expect(page).not.toHaveURL(/shop-content/);
  });

  test("leaving a page with no edits, or after saving, never asks", async ({ page }) => {
    await editor.signIn(page);
    await open(page);
    await page.locator('a[href="/en/admin"]').first().click();
    await expect(page).not.toHaveURL(/shop-content/);
    await expect(page.getByRole("alertdialog")).toHaveCount(0);
  });

  test("the browser warns on unload while edits are unsaved, and stops once they are saved", async ({ page }) => {
    await editor.signIn(page);
    await open(page);
    const warns = () =>
      page.evaluate(() => {
        const event = new Event("beforeunload", { cancelable: true });
        window.dispatchEvent(event);
        return event.defaultPrevented;
      });
    expect(await warns()).toBe(false);
    await field(page, "phone").fill("02112345678");
    expect(await warns()).toBe(true);
    await saveButton(page).click();
    await expect(toastText(page, "Contact details saved")).toBeVisible();
    expect(await warns()).toBe(false);
  });
});

test.describe("stale saves", () => {
  test("keeps the typed text, shows Someone else changed this, keeps Save disabled until Reload, and Reload shows their version", async ({ page }) => {
    await editor.signIn(page);
    await open(page);
    // Another admin saves first.
    await pool.query("UPDATE shop_contact SET support_email = 'theirs@shop.example', updated_at = clock_timestamp() WHERE id = 1");
    await field(page, "email").fill("mine@shop.example");
    await field(page, "phone").fill("02112345678");
    await saveButton(page).click();

    const notice = tab(page).locator('[data-slot="stale-notice"]');
    await expect(notice).toContainText("Someone else changed this");
    await expect(notice.getByRole("button", { name: "Reload" })).toBeVisible();
    await expect(field(page, "email")).toHaveValue("mine@shop.example");
    await expect(field(page, "phone")).toHaveValue("02112345678");
    await expect(saveButton(page)).toBeDisabled();
    await field(page, "hoursEn").fill("still typing");
    await expect(saveButton(page)).toBeDisabled();
    expect((await pool.query("SELECT support_email, support_phone FROM shop_contact WHERE id = 1")).rows[0]).toEqual({ support_email: "theirs@shop.example", support_phone: null });

    await notice.getByRole("button", { name: "Reload" }).click();
    await expect(notice).toHaveCount(0);
    await expect(field(page, "email")).toHaveValue("theirs@shop.example");
    await expect(field(page, "phone")).toHaveValue("");
    await expect(saveButton(page)).toBeDisabled();
    // After Reload a new edit saves normally on the new version.
    await field(page, "phone").fill("02112345678");
    await saveButton(page).click();
    await expect(toastText(page, "Contact details saved")).toBeVisible();
  });
});

test.describe("phone width", () => {
  test("is one column, scrolls nothing sideways, and keeps every control reachable at 390px", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await editor.signIn(page);
    await open(page);
    await addLink(page, "social", "Instagram", "https://instagram.com/shop");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    const [fa, en] = await Promise.all([field(page, "hoursFa").boundingBox(), field(page, "hoursEn").boundingBox()]);
    expect(en!.y).toBeGreaterThan(fa!.y + fa!.height - 1);
    await expect(card(page, "social").getByRole("button", { name: "Remove link 1" })).toBeVisible();
  });
});

for (const locale of ["fa", "en"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    for (const [size, viewport] of [["1440", { width: 1440, height: 900 }], ["390", { width: 390, height: 844 }]] as const) {
      test(`${locale} · ${scheme} · ${size}px: the Contact tab passes axe, empty, filled, with errors and stale`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize(viewport);
        await editor.signIn(page);
        const prefix = locale === "en" ? "/en" : "";
        const scan = async (name: string) => {
          await expect(page.locator("html")).toHaveAttribute("dir", locale === "fa" ? "rtl" : "ltr");
          const results = await new AxeBuilder({ page }).disableRules(["color-contrast"]).analyze();
          expect(results.violations.map((v) => `${name} — ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
        };
        await open(page, `${prefix}/admin/shop-content?tab=contact`);
        await scan("empty");

        await field(page, "email").fill("hello@shop.example");
        await addLink(page, "messaging", "WhatsApp", "https://wa.me/1");
        await addLink(page, "social", "Instagram", "https://instagram.com/shop");
        await expect(page.locator('[data-slot="tab-contact"] [data-slot="dirty-dot"]')).toBeVisible();
        await scan("filled and unsaved");

        await field(page, "phone").fill("1");
        await addLink(page, "social", "instagram", "not a url");
        await saveButton(page).click();
        await expect(page.locator("#contact-phone-error")).toBeVisible();
        await scan("validation errors");
        // On a phone the toast sits over the Save button; move the pointer off it and let it go before the next save.
        await page.mouse.move(0, 0);
        await expect(page.locator("[data-sonner-toast]")).toHaveCount(0, { timeout: 15_000 });

        await field(page, "phone").fill("02112345678");
        await field(page, "socialLinks-1-platform").fill("Telegram");
        await page.locator("#contact-socialLinks-1-url").fill("https://t.me/shop");
        await saveButton(page).click();
        await expect(page.locator("[data-sonner-toast]").first()).toBeVisible();
        await page.mouse.move(0, 0);
        await expect(page.locator("[data-sonner-toast]")).toHaveCount(0, { timeout: 15_000 });
        await expect(saveButton(page)).toBeDisabled();
        await scan("saved");

        await pool.query("UPDATE shop_contact SET support_email = 'other@shop.example', updated_at = clock_timestamp() WHERE id = 1");
        await field(page, "email").fill("late@shop.example");
        await saveButton(page).click();
        await expect(tab(page).locator('[data-slot="stale-notice"]')).toBeVisible();
        await scan("stale");
      });
    }
  }
}
