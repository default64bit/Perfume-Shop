import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated, settleAnimations } from "./support/page";
import { expect, test } from "./support/test";

// The Table | Cards switch on seven admin lists through the real server (admin-shell spec "Table and card
// views"): every list opens as a table, Cards shows the same page of records as cards with the same actions
// and pager, the choice lasts through search, paging and tabs but not a reload, and the card view passes axe
// in both locales, both colour schemes and two screen sizes. Needs the dev server with the mock SMS adapter.
test.describe.configure({ mode: "serial" });

const TAG = `e2ecard${Date.now()}`;
const CODE = TAG.toUpperCase();
let admin: AdminAccount;
const created: { path: string; query?: string }[] = [];

/** Calls the admin API from the signed-in page (same origin, so the CSRF guard accepts it). */
async function api<T>(page: Page, method: string, url: string, body?: unknown): Promise<T> {
  return page.evaluate(
    async ({ method, url, body }) => {
      const response = await fetch(url, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
      if (!response.ok) throw new Error(`${method} ${url}: ${response.status} ${await response.text()}`);
      return response.status === 204 ? null : response.json();
    },
    { method, url, body },
  ) as Promise<T>;
}

const days = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
const switchGroup = (page: Page, locale: "fa" | "en" = "en") => page.getByRole("group", { name: locale === "fa" ? "نمایش" : "View" });
const cardsButton = (page: Page, locale: "fa" | "en" = "en") => switchGroup(page, locale).getByRole("button", { name: locale === "fa" ? "کارت‌ها" : "Cards" });
const tableButton = (page: Page, locale: "fa" | "en" = "en") => switchGroup(page, locale).getByRole("button", { name: locale === "fa" ? "جدول" : "Table" });
const cards = (page: Page) => page.locator('[data-slot="card-list"] > ul > li');

test.beforeAll(async ({ browser }) => {
  admin = await createAdminAccount("+989125550193");
  const page = await browser.newPage();
  await admin.signIn(page);
  const make = async (path: string, body: unknown) => {
    const record = await api<{ id: string; updatedAt: string }>(page, "POST", path, body);
    created.push({ path: `${path}/${record.id}`, query: path.endsWith("discounts") ? `?expectedUpdatedAt=${encodeURIComponent(record.updatedAt)}` : undefined });
  };
  await make("/api/v1/admin/brands", { nameEn: `${TAG} Brand`, nameFa: "برند آزمون" });
  await make("/api/v1/admin/scent-notes", { nameEn: `${TAG} Note`, nameFa: "نت آزمون" });
  await make("/api/v1/admin/occasions", { nameEn: `${TAG} Occasion`, nameFa: "مناسبت آزمون" });
  await make("/api/v1/admin/discounts", { code: CODE, percentage: 15, startsAt: days(-1), endsAt: days(30), minSubtotalToman: 500_000, maxRedemptions: 50 });
  await make("/api/v1/admin/promotions", { titleEn: `${TAG} Sale`, titleFa: "حراج آزمون", subtitleEn: "", subtitleFa: "", percentage: 20, startsAt: days(-1), endsAt: days(30) });
  await page.close();
});
test.afterAll(async ({ browser }) => {
  const page = await browser.newPage();
  await admin.signIn(page);
  for (const record of created.reverse()) await api(page, "DELETE", `${record.path}${record.query ?? ""}`).catch(() => undefined);
  await page.close();
  await admin?.cleanup();
});

const LISTS = [
  { name: "Brands", path: `/en/admin/brands?q=${TAG}`, card: "row-card", text: `${TAG} Brand` },
  { name: "Scent notes", path: `/en/admin/scent-notes?q=${TAG}`, card: "stat-card", text: `${TAG} Note` },
  { name: "Occasions", path: `/en/admin/occasions?q=${TAG}`, card: "stat-card", text: `${TAG} Occasion` },
  { name: "Bottle sizes", path: "/en/admin/bottle-sizes", card: "row-card", text: " ml" },
  { name: "Discount codes", path: `/en/admin/discounts?q=${TAG}`, card: "row-card", text: CODE },
  { name: "Promotions", path: `/en/admin/discounts?tab=promotions&q=${TAG}`, card: "tile-card", text: `${TAG} Sale` },
  { name: "Roles", path: "/en/admin/roles", card: "stat-card", text: "Super admin" },
] as const;

for (const list of LISTS) {
  test(`${list.name} opens as a table and switches to the same records as cards and back`, async ({ page }) => {
    await admin.signIn(page);
    await gotoHydrated(page, list.path);
    const rows = page.locator("tbody tr");
    await expect(rows.first()).toContainText(list.text);
    await expect(tableButton(page)).toHaveAttribute("aria-pressed", "true");
    const count = await rows.count();

    await cardsButton(page).click();
    await expect(cardsButton(page)).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("table")).toHaveCount(0);
    await expect(cards(page)).toHaveCount(count);
    await expect(page.locator(`[data-slot="${list.card}"]`).first()).toContainText(list.text);
    await expect(page.locator('[data-slot="table-pagination"]')).toBeVisible();

    await tableButton(page).click();
    await expect(page.locator("tbody tr")).toHaveCount(count);
  });
}

test("the choice lasts through a search and the Codes/Promotions tabs, but a reload opens the table again", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, "/en/admin/brands");
  await cardsButton(page).click();
  await page.getByLabel("Search brands").fill(TAG);
  await expect(page).toHaveURL(new RegExp(`q=${TAG}`));
  await expect(cards(page)).toHaveCount(1);
  await expect(page.locator("table")).toHaveCount(0);
  await page.getByLabel("Search brands").fill(`${TAG}-nothing`);
  await expect(page.getByText("No brands match")).toBeVisible();
  await expect(cardsButton(page)).toHaveAttribute("aria-pressed", "true");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-hydrated", "true");
  await expect(tableButton(page)).toHaveAttribute("aria-pressed", "true");

  await gotoHydrated(page, `/en/admin/discounts?q=${TAG}`);
  await cardsButton(page).click();
  await expect(page.locator('[data-slot="row-card"]')).toContainText(CODE);
  await page.getByRole("tab", { name: "Promotions" }).click();
  await page.getByLabel("Search promotions").fill(TAG);
  await expect(page).toHaveURL(new RegExp(`tab=promotions.*q=${TAG}|q=${TAG}.*tab=promotions`));
  await expect(page.locator('[data-slot="tile-card"]')).toHaveCount(1);
  await expect(page.locator('[data-slot="tile-card"]')).toContainText(`${TAG} Sale`);
  await expect(page.locator('[data-slot="tile-card"] [data-slot="tile-top"]')).toContainText("20%");
});

test("a card keeps its row's actions, and a role card opens the role", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, `/en/admin/brands?q=${TAG}`);
  await cardsButton(page).click();
  await page.getByRole("button", { name: `Actions for ${TAG} Brand` }).click();
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await expect(page.getByLabel("English name")).toHaveValue(`${TAG} Brand`);
  await page.getByRole("button", { name: "Cancel" }).click();

  await gotoHydrated(page, `/en/admin/discounts?q=${TAG}`);
  await cardsButton(page).click();
  await page.getByRole("button", { name: `Actions for ${CODE}` }).click();
  await page.getByRole("menuitem", { name: "Disable" }).click();
  await expect(page.getByRole("alertdialog")).toContainText(CODE);
  await page.getByRole("button", { name: "Cancel" }).click();

  await gotoHydrated(page, "/en/admin/roles");
  await cardsButton(page).click();
  await page.locator('[data-slot="stat-card"]').filter({ hasText: "Super admin" }).click();
  await expect(page).toHaveURL(/\/en\/admin\/roles\/[0-9a-f-]{36}$/);
});

for (const locale of ["fa", "en"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    for (const [size, viewport] of [["1440", { width: 1440, height: 900 }], ["390", { width: 390, height: 844 }]] as const) {
      test(`${locale} · ${scheme} · ${size}px: the card views pass axe and fit the screen @a11y`, async ({ page }) => {
        test.setTimeout(120_000);
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize(viewport);
        const prefix = locale === "en" ? "/en" : "";
        await admin.signIn(page);
        for (const [name, path, card] of [
          ["brands", `/admin/brands?q=${TAG}`, "row-card"],
          ["scent notes", `/admin/scent-notes?q=${TAG}`, "stat-card"],
          ["promotions", `/admin/discounts?tab=promotions&q=${TAG}`, "tile-card"],
          ["roles", "/admin/roles", "stat-card"],
        ] as const) {
          await gotoHydrated(page, `${prefix}${path}`);
          await cardsButton(page, locale).click();
          await expect(page.locator(`[data-slot="${card}"]`).first()).toBeVisible();
          await settleAnimations(page);
          await expect(page.locator("html")).toHaveAttribute("dir", locale === "fa" ? "rtl" : "ltr");
          expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${name} page overflow`).toBeLessThanOrEqual(0);
          // Contrast is checked on the switch and the cards only: the rest of the page is outside this change.
          const whole = await new AxeBuilder({ page }).disableRules(["color-contrast"]).analyze();
          const contrast = await new AxeBuilder({ page }).include('[data-slot="view-switch"]').include('[data-slot="card-list"]').withRules(["color-contrast"]).analyze();
          expect([...whole.violations, ...contrast.violations].map((v) => `${name} — ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
        }
      });
    }
  }
}
