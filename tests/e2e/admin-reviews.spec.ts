import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import type { Page } from "@playwright/test";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// The admin Reviews page through the real server (admin-reviews spec): tabs, columns, search and
// filter in the URL, the Sheet with its deep link and focus return, the states, and axe in both
// locales, both colour schemes and two screen sizes. Test reviews are inserted for the run and removed after.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial" });

const TAG = `e2erev${Date.now()}`;
const PHONE_BASE = 9_130_000_000 + (Date.now() % 1_000_000) * 10;
let admin: AdminAccount;
let moderatorOnly: AdminAccount;
let outsider: AdminAccount;
let pool: pg.Pool;
const userIds: string[] = [];
const perfumeIds: string[] = [];
const ids: Record<string, string> = {};

async function user(given: string | null, family: string | null, status = "active") {
  const phone = `+98${PHONE_BASE + userIds.length}`;
  const row = await pool.query("INSERT INTO users (phone_e164, phone_verified_at, given_name, family_name, status) VALUES ($1, now(), $2, $3, $4) RETURNING id", [phone, given, family, status]);
  userIds.push(row.rows[0].id as string);
  return { id: row.rows[0].id as string, phone };
}
let brandId = "";
async function perfume(nameEn: string, nameFa: string, status: string) {
  const slug = nameEn.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const row = await pool.query(
    "INSERT INTO perfumes (name_en, name_fa, description_en, description_fa, brand_id, gender, temperature, search_text) VALUES ($1, $2, 'd', 'د', $3, 'both', 'warm', $4) RETURNING id",
    [nameEn, nameFa, brandId, `${nameEn.toLowerCase()} ${nameFa}`],
  );
  const id = row.rows[0].id as string;
  perfumeIds.push(id);
  await pool.query("INSERT INTO perfume_slugs (perfume_id, slug) VALUES ($1, $2)", [id, slug]);
  await pool.query("UPDATE perfumes SET slug = $2, status = $3, published_at = $4 WHERE id = $1", [id, slug, status, status === "published" ? new Date() : null]);
  return id;
}
async function review(key: string, userId: string, perfumeId: string, status: string, options: { ranking?: number; body?: string; day: number; moderator?: string; reason?: string }) {
  const created = new Date(Date.UTC(2026, 0, options.day, 9));
  const moderated = status === "pending" ? null : new Date(Date.UTC(2026, 0, options.day, 12));
  const row = await pool.query(
    `INSERT INTO reviews (user_id, perfume_id, ranking, body, status, verified_at, moderation_reason, moderated_by, moderated_at, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
    [userId, perfumeId, options.ranking ?? 4, options.body ?? "A quiet scent.", status, status === "verified" || status === "hidden" ? moderated : null, options.reason ?? null, moderated ? options.moderator : null, moderated, created],
  );
  ids[key] = row.rows[0].id as string;
}

test.beforeAll(async () => {
  admin = await createAdminAccount("+989125550241");
  moderatorOnly = await createAdminAccount("+989125550242", { permissions: ["moderate-reviews"] });
  outsider = await createAdminAccount("+989125550243", { permissions: ["view-orders"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  brandId = (await pool.query("INSERT INTO brands (name_en, search_text) VALUES ($1, $1) RETURNING id", [TAG])).rows[0].id as string;
  const published = await perfume(`${TAG} Oud`, `عود ${TAG}`, "published");
  const draft = await perfume(`${TAG} Draft`, `پیش‌نویس ${TAG}`, "draft");
  const archived = await perfume(`${TAG} Archived`, `بایگانی ${TAG}`, "archived");
  const moderator = await user("Mina", "Admin");
  const sara = await user("Sara", "Rad");
  const disabled = await user("Off", "Line", "disabled");
  const nameless = await user(null, null);
  await review("pendingOld", sara.id, published, "pending", { day: 1, ranking: 5, body: "First line\nSecond line that stays on its own line." });
  await review("pendingDraft", disabled.id, draft, "pending", { day: 2, ranking: 2 });
  await review("pendingArchived", nameless.id, archived, "pending", { day: 3, ranking: 3 });
  await review("verified", sara.id, archived, "verified", { day: 4, moderator: moderator.id });
  await review("rejected", disabled.id, published, "rejected", { day: 5, moderator: moderator.id, reason: "Contains a phone number" });
  await review("hidden", nameless.id, published, "hidden", { day: 6, moderator: moderator.id, reason: "Off topic" });
  // A second page of verified reviews, for the deep link to a review that is not on the current page.
  for (let i = 0; i < 22; i += 1) {
    const filler = await user("Filler", String(i));
    await review(`verified${i}`, filler.id, draft, "verified", { day: 1, moderator: moderator.id });
  }
  ids.moderatorPhone = sara.phone;
});
test.afterAll(async () => {
  await pool?.query("DELETE FROM reviews WHERE perfume_id = ANY($1)", [perfumeIds]);
  // A perfume and its slug reference each other: release the slug first, then delete both.
  await pool?.query("UPDATE perfumes SET status = 'draft', published_at = NULL, slug = NULL WHERE id = ANY($1)", [perfumeIds]);
  await pool?.query("DELETE FROM perfume_slugs WHERE perfume_id = ANY($1)", [perfumeIds]);
  await pool?.query("DELETE FROM perfumes WHERE id = ANY($1)", [perfumeIds]);
  await pool?.query("DELETE FROM brands WHERE id = $1", [brandId]);
  await pool?.query("DELETE FROM users WHERE id = ANY($1)", [userIds]);
  await pool?.end();
  await admin?.cleanup();
  await moderatorOnly?.cleanup();
  await outsider?.cleanup();
});

const row = (page: Page, text: string | RegExp) => page.locator("tbody tr").filter({ hasText: text });

test("tabs, columns and the per-tab order", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, `/en/admin/reviews?q=${TAG}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Reviews");
  await expect(page.getByRole("tab", { selected: true })).toContainText("Pending");
  await expect(page.getByRole("tab", { name: /^Pending \(\d+\)$/ })).toBeVisible();

  // Pending: oldest first, with the draft and archived badges, the disabled author and "No name".
  const rows = page.locator("tbody tr");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText("Sara Rad");
  await expect(rows.nth(0)).toContainText(`${TAG} Oud`);
  await expect(rows.nth(0)).toContainText("5 of 5 stars");
  await expect(rows.nth(0).locator("[dir=ltr]")).toContainText(/^09\d{2} \d{3} \d{4}$/);
  await expect(rows.nth(1)).toContainText("Off Line");
  await expect(rows.nth(1)).toContainText("Disabled");
  await expect(rows.nth(1)).toContainText("Draft");
  await expect(rows.nth(2)).toContainText("No name");
  await expect(rows.nth(2)).toContainText("Archived");
  await expect(page.getByRole("link", { name: `${TAG} Oud` }).first()).toHaveAttribute("href", `/en/admin/products/${(await pool.query("SELECT id FROM perfumes WHERE name_en = $1", [`${TAG} Oud`])).rows[0].id}`);
  await expect(page.getByRole("columnheader", { name: "Reason" })).toHaveCount(0);

  await page.getByRole("tab", { name: "Verified" }).click();
  await expect(page).toHaveURL(new RegExp(`status=verified`));
  await expect(page.getByRole("columnheader", { name: "Moderated" })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Reason" })).toHaveCount(0);
  await expect(row(page, "Sara Rad")).toContainText("Mina Admin");

  await page.getByRole("tab", { name: "Rejected" }).click();
  await expect(page.getByRole("columnheader", { name: "Reason" })).toBeVisible();
  await expect(row(page, "Off Line")).toContainText("Contains a phone number");
  await page.getByRole("tab", { name: "Hidden" }).click();
  await expect(row(page, "No name")).toContainText("Off topic");
});

test("search, the Ranking filter and Clear filters round-trip through the URL", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, "/en/admin/reviews");
  await page.getByRole("searchbox", { name: "Search reviews" }).fill(`${TAG} draft`);
  await expect(page).toHaveURL(/q=/);
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(page.locator("tbody tr").first()).toContainText("Off Line");

  await page.getByRole("combobox", { name: "Ranking" }).click();
  await page.getByRole("option", { name: "3 of 5 stars" }).click();
  await expect(page).toHaveURL(/ranking=3/);
  await expect(page.getByText("No reviews match")).toBeVisible();
  await page.getByRole("button", { name: "Clear filters" }).first().click();
  await expect(page).toHaveURL(/\/en\/admin\/reviews$/);

  // A phone-shaped search is an exact author match.
  const phone = `0${String(ids.moderatorPhone).slice(3)}`;
  await page.getByRole("tab", { name: "Verified" }).click();
  await page.getByRole("searchbox", { name: "Search reviews" }).fill(phone);
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(page.locator("tbody tr").first()).toContainText("Sara Rad");

  // Invalid values in the URL are dropped, and a page past the end moves to the last page.
  await gotoHydrated(page, "/en/admin/reviews?status=bogus&ranking=9&page=0&review=nope");
  await expect(page.getByRole("tab", { selected: true })).toContainText("Pending");
  await gotoHydrated(page, `/en/admin/reviews?status=verified&page=99`);
  await expect(page).toHaveURL(/page=2/);
  await expect(page.locator("tbody tr").first()).toBeVisible();
  await page.getByRole("button", { name: "Previous" }).click();
  await expect(page).not.toHaveURL(/page=/);
});

test("the Sheet opens from a row, keeps line breaks, and Esc returns focus to the row", async ({ page }) => {
  await admin.signIn(page);
  await gotoHydrated(page, `/en/admin/reviews?q=${TAG}`);
  await row(page, "Sara Rad").click();
  await expect(page).toHaveURL(new RegExp(`review=${ids.pendingOld}`));
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("heading", { name: "Review" })).toBeVisible();
  await expect(sheet.locator('[data-slot="review-body"]')).toHaveText("First line\nSecond line that stays on its own line.");
  await expect(sheet.locator('[data-slot="review-body"]')).toHaveCSS("white-space", "pre-wrap");
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(page).not.toHaveURL(/review=/);
  await expect(row(page, "Sara Rad").getByRole("button", { name: /Actions for/ })).toBeFocused();

  // The row's menu has an Open action too.
  await row(page, "Sara Rad").getByRole("button", { name: /Actions for/ }).click();
  await page.getByRole("menuitem", { name: "Open" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("a deep link opens a review that is not on the listed page, and an unknown id says so", async ({ page }) => {
  await admin.signIn(page);
  // The Pending tab lists page 1; this review is verified, so it is not in the list at all.
  await gotoHydrated(page, `/en/admin/reviews?review=${ids.hidden}`);
  const sheet = page.getByRole("dialog");
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText("Off topic");
  await expect(sheet).toContainText("Mina Admin");
  await expect(sheet.locator("tbody, table")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page).not.toHaveURL(/review=/);

  // A verified review on page 2 of its tab: page 1 is listed and the Sheet shows that review in full.
  await gotoHydrated(page, `/en/admin/reviews?status=verified&review=${ids.verified0}`);
  await expect(page.getByRole("dialog")).toContainText("Filler 0");
  await expect(page.locator("tbody tr")).toHaveCount(20);
  await expect(page.locator("tbody tr").filter({ hasText: "Filler 0" })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await gotoHydrated(page, "/en/admin/reviews?review=00000000-0000-4000-8000-000000000000");
  await expect(page.getByRole("dialog")).toContainText("This review no longer exists");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("the states: loading, empty per tab, no results and the load error with Retry", async ({ page }) => {
  await admin.signIn(page);
  const empty = { items: [], total: 0, page: 1, pageSize: 20, pendingCount: 0 };
  await page.route(/\/api\/v1\/admin\/reviews\?.*/, (route) => route.fulfill({ json: empty }));
  for (const [tab, message] of [["Pending", "No reviews waiting for verification"], ["Verified", "No verified reviews"], ["Rejected", "No rejected reviews"], ["Hidden", "No hidden reviews"]] as const) {
    await gotoHydrated(page, `/en/admin/reviews?status=${tab.toLowerCase()}`);
    await expect(page.getByText(message)).toBeVisible();
  }
  await page.unrouteAll();

  // First load shows skeleton rows until the response arrives.
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => (release = resolve));
  await page.route(/\/api\/v1\/admin\/reviews\?.*/, async (route) => {
    await gate;
    await route.continue();
  });
  await gotoHydrated(page, "/en/admin/reviews");
  await expect(page.locator('[data-slot="list-loading"]')).toBeVisible();
  release();
  await expect(page.locator("tbody tr").first()).toBeVisible();
  await page.unrouteAll();

  // A failed load shows the inline alert with Retry.
  let fail = true;
  await page.route(/\/api\/v1\/admin\/reviews\?.*/, (route) => (fail ? route.fulfill({ status: 500, json: { statusCode: 500, data: { code: "internal_error" } } }) : route.continue()));
  await gotoHydrated(page, "/en/admin/reviews");
  await expect(page.getByRole("alert").filter({ hasText: "Reviews could not be loaded." })).toBeVisible();
  fail = false;
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(page.locator("tbody tr").first()).toBeVisible();
});

test("the page answers the admin 404 without moderate-reviews, and the API refuses the same admin", async ({ page, request }) => {
  expect((await request.get("/api/v1/admin/reviews")).status()).toBe(401);
  await outsider.signIn(page);
  expect((await page.goto("/en/admin/reviews"))?.status()).toBe(404);
  const status = await page.evaluate(async () => (await fetch("/api/v1/admin/reviews")).status);
  expect(status).toBe(403);
  await moderatorOnly.signIn(page);
  expect((await page.goto("/en/admin/reviews"))?.status()).toBe(200);
});

for (const locale of ["fa", "en"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    for (const [size, viewport] of [["1440", { width: 1440, height: 900 }], ["390", { width: 390, height: 844 }]] as const) {
      test(`${locale} · ${scheme} · ${size}px: the page and its Sheet pass axe, in the right direction, with no page scroll`, async ({ page }) => {
        test.setTimeout(120_000);
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize(viewport);
        await admin.signIn(page);
        const prefix = locale === "en" ? "/en" : "";
        const check = async (name: string) => {
          await expect(page.locator("html")).toHaveAttribute("dir", locale === "fa" ? "rtl" : "ltr");
          expect(await page.evaluate(() => document.documentElement.classList.contains("dark")), `${name} scheme`).toBe(scheme === "dark");
          expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${name} overflow`).toBeLessThanOrEqual(0);
          const results = await new AxeBuilder({ page }).disableRules(["color-contrast"]).analyze();
          expect(results.violations.map((v) => `${name} — ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
        };
        await gotoHydrated(page, `${prefix}/admin/reviews`);
        await expect(page.locator("tbody tr").first()).toBeVisible();
        await check("pending list");
        await gotoHydrated(page, `${prefix}/admin/reviews?status=rejected`);
        await expect(page.locator("tbody tr").first()).toBeVisible();
        await check("rejected list");
        await gotoHydrated(page, `${prefix}/admin/reviews?review=${ids.rejected}`);
        await expect(page.getByRole("dialog")).toBeVisible();
        await expect(page.getByRole("dialog")).toContainText("Contains a phone number");
        // The Sheet comes from the inline-end side: left in fa, right in en; full width on a phone.
        const box = (await page.getByRole("dialog").boundingBox())!;
        const pageWidth = await page.evaluate(() => document.documentElement.getBoundingClientRect().width);
        if (size === "390") expect(box.width).toBeGreaterThanOrEqual(pageWidth - 1);
        else if (locale === "fa") expect(box.x).toBeLessThan(viewport.width / 2);
        else expect(box.x + box.width).toBeGreaterThan(viewport.width / 2);
        await check("review sheet");
      });
    }
  }
}
