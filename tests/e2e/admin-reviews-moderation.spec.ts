import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import type { Page } from "@playwright/test";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// Review moderation through the real server (admin-reviews spec "Moderation actions"): Verify in one
// click, Reject and Hide behind the reason dialog, the already-moderated path, an own review, and the
// list, Pending count and menu badge refreshing together. Reviews are inserted per test and removed after.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial" });

const TAG = `e2emod${Date.now()}`;
const PHONE_BASE = 9_140_000_000 + (Date.now() % 1_000_000) * 10;
const ADMIN_PHONE = "+989125550251";
let admin: AdminAccount;
let pool: pg.Pool;
let adminUserId = "";
let brandId = "";
const userIds: string[] = [];
const perfumeIds: string[] = [];
let counter = 0;

async function user(given: string) {
  const row = await pool.query("INSERT INTO users (phone_e164, phone_verified_at, given_name, family_name) VALUES ($1, now(), $2, 'Shopper') RETURNING id", [`+98${PHONE_BASE + userIds.length}`, given]);
  userIds.push(row.rows[0].id as string);
  return row.rows[0].id as string;
}
async function perfume(nameEn: string) {
  const slug = nameEn.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const row = await pool.query(
    "INSERT INTO perfumes (name_en, name_fa, description_en, description_fa, brand_id, gender, temperature, search_text) VALUES ($1, 'عطر', 'd', 'د', $2, 'both', 'warm', lower($1)) RETURNING id",
    [nameEn, brandId],
  );
  const id = row.rows[0].id as string;
  perfumeIds.push(id);
  await pool.query("INSERT INTO perfume_slugs (perfume_id, slug) VALUES ($1, $2)", [id, slug]);
  await pool.query("UPDATE perfumes SET slug = $2, status = 'published', published_at = now() WHERE id = $1", [id, slug]);
  return id;
}
/** A review of its own perfume, so its name is unique and the list can be narrowed to it by search. */
async function review(status: "pending" | "verified" | "rejected" | "hidden", options: { author?: string; ownerId?: string } = {}) {
  counter += 1;
  const name = `${TAG} P${counter}`;
  const perfumeId = await perfume(name);
  const userId = options.ownerId ?? (await user(options.author ?? `Author${counter}`));
  const now = new Date();
  const moderated = status === "pending" ? null : now;
  const row = await pool.query(
    `INSERT INTO reviews (user_id, perfume_id, ranking, body, status, verified_at, moderation_reason, moderated_by, moderated_at)
     VALUES ($1,$2,4,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [userId, perfumeId, "A quiet scent.", status, status === "verified" || status === "hidden" ? now : null, status === "rejected" || status === "hidden" ? "seeded" : null, moderated ? userIds[0] : null, moderated],
  );
  return { id: row.rows[0].id as string, name };
}
const statusOf = async (id: string) => (await pool.query("SELECT status, moderation_reason, moderated_by FROM reviews WHERE id = $1", [id])).rows[0] as { status: string; moderation_reason: string | null; moderated_by: string | null };

test.beforeAll(async () => {
  admin = await createAdminAccount(ADMIN_PHONE, { permissions: ["moderate-reviews"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  adminUserId = (await pool.query("SELECT id FROM users WHERE phone_e164 = $1", [ADMIN_PHONE])).rows[0].id as string;
  brandId = (await pool.query("INSERT INTO brands (name_en, search_text) VALUES ($1, $1) RETURNING id", [TAG])).rows[0].id as string;
  await user("Moderator"); // userIds[0]: the recorded moderator of seeded moderated reviews
});
test.afterAll(async () => {
  await pool?.query("DELETE FROM reviews WHERE perfume_id = ANY($1)", [perfumeIds]);
  await pool?.query("UPDATE perfumes SET status = 'draft', published_at = NULL, slug = NULL WHERE id = ANY($1)", [perfumeIds]);
  await pool?.query("DELETE FROM perfume_slugs WHERE perfume_id = ANY($1)", [perfumeIds]);
  await pool?.query("DELETE FROM perfumes WHERE id = ANY($1)", [perfumeIds]);
  await pool?.query("DELETE FROM brands WHERE id = $1", [brandId]);
  await pool?.query("DELETE FROM users WHERE id = ANY($1)", [userIds]);
  await pool?.end();
  await admin?.cleanup();
});

const open = (page: Page, name: string, status = "pending", locale = "en") => gotoHydrated(page, `${locale === "en" ? "/en" : ""}/admin/reviews?status=${status}&q=${encodeURIComponent(name)}`);
const row = (page: Page, name: string) => page.locator("tbody tr").filter({ hasText: name });
const toastText = (page: Page) => page.locator("[data-sonner-toast]");
const pendingTab = (page: Page) => page.getByRole("tab", { name: /^Pending/ });
const count = async (page: Page, locator: ReturnType<Page["locator"]>) => Number(((await locator.textContent()) ?? "").replace(/\D/g, "") || 0);
const badge = (page: Page) => page.locator('[data-slot="admin-nav-count"]');

test("Verify is one click: the review leaves the tab, the Pending count and the nav badge drop together", async ({ page }) => {
  const target = await review("pending");
  await admin.signIn(page);
  await open(page, target.name);
  await expect(row(page, target.name)).toBeVisible();
  const tabBefore = await count(page, pendingTab(page));
  await expect(badge(page)).toBeVisible();
  const badgeBefore = await count(page, badge(page));
  expect(tabBefore).toBeGreaterThanOrEqual(1);

  await row(page, target.name).getByRole("button", { name: /Actions for/ }).click();
  await expect(page.getByRole("menuitem")).toHaveText(["Open", "Verify", "Reject"]);
  await page.getByRole("menuitem", { name: "Verify" }).click();

  await expect(toastText(page).first()).toContainText("Review verified");
  await expect(toastText(page).first()).toContainText("Public pages update within a few minutes");
  await expect(row(page, target.name)).toHaveCount(0);
  await expect(pendingTab(page)).toContainText(tabBefore - 1 === 0 ? "Pending" : `(${tabBefore - 1})`);
  if (badgeBefore - 1 > 0) await expect(badge(page)).toHaveText(badgeBefore - 1 > 99 ? "99+" : String(badgeBefore - 1));
  else await expect(badge(page)).toHaveCount(0);
  const stored = await statusOf(target.id);
  expect(stored).toMatchObject({ status: "verified", moderated_by: adminUserId });
  const audit = await pool.query("SELECT action FROM admin_audit_events WHERE entity_id::text = $1", [target.id]);
  expect(audit.rows.map((r) => r.action)).toEqual(["review.verify"]);
});

test("Reject asks for a reason: blank and short are refused inline, a valid one rejects and shows on the Rejected tab", async ({ page }) => {
  const target = await review("pending");
  await admin.signIn(page);
  await open(page, target.name);
  await row(page, target.name).getByRole("button", { name: /Actions for/ }).click();
  await page.getByRole("menuitem", { name: "Reject" }).click();
  const dialog = page.getByRole("dialog", { name: "Reject this review?" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("0 / 500")).toBeVisible();

  let requests = 0;
  page.on("request", (request) => request.method() === "POST" && request.url().includes("/reject") && (requests += 1));
  await dialog.getByRole("button", { name: "Reject review" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Write a reason of at least 3 characters");
  await dialog.getByLabel(/Reason/).fill("ab");
  await expect(dialog.getByText("2 / 500")).toBeVisible();
  await dialog.getByRole("button", { name: "Reject review" }).click();
  await expect(dialog.getByRole("alert")).toHaveText("Write a reason of at least 3 characters");
  expect(requests).toBe(0);
  expect((await statusOf(target.id)).status).toBe("pending");

  await dialog.getByLabel(/Reason/).fill("  Contains a phone number  ");
  await dialog.getByRole("button", { name: "Reject review" }).click();
  await expect(toastText(page).first()).toContainText("Review rejected");
  await expect(dialog).toHaveCount(0);
  await expect(row(page, target.name)).toHaveCount(0);
  expect(await statusOf(target.id)).toMatchObject({ status: "rejected", moderation_reason: "Contains a phone number" });

  await page.getByRole("tab", { name: "Rejected" }).click();
  await expect(row(page, target.name)).toContainText("Contains a phone number");
  // Rejected rows are read-only: no actions menu, but the row still opens its Sheet without a footer.
  await expect(row(page, target.name).getByRole("button", { name: /Actions for/ })).toHaveCount(0);
  await row(page, target.name).click();
  await expect(page.getByRole("dialog")).toContainText("Contains a phone number");
  await expect(page.locator('[data-slot="review-actions-footer"]')).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(row(page, target.name)).toBeFocused();
});

test("Hide from the Sheet: reason dialog, the Sheet closes, the review leaves the Verified tab", async ({ page }) => {
  const target = await review("verified");
  await admin.signIn(page);
  await open(page, target.name, "verified");
  await row(page, target.name).click();
  const sheet = page.getByRole("dialog", { name: "Review" });
  await expect(sheet).toBeVisible();
  await expect(sheet.locator('[data-slot="review-actions-footer"]').getByRole("button")).toHaveText(["Hide"]);
  await sheet.getByRole("button", { name: "Hide" }).click();
  const dialog = page.getByRole("dialog", { name: "Hide this review?" });
  await dialog.getByLabel(/Reason/).fill("Off topic");
  await dialog.getByRole("button", { name: "Hide review" }).click();
  await expect(toastText(page).first()).toContainText("Review hidden");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).not.toHaveURL(/review=/);
  await expect(row(page, target.name)).toHaveCount(0);
  expect(await statusOf(target.id)).toMatchObject({ status: "hidden", moderation_reason: "Off topic" });
  await page.getByRole("tab", { name: "Hidden" }).click();
  await expect(row(page, target.name)).toContainText("Off topic");
});

test("another moderator got there first: 409 shows the already-moderated message and the row disappears", async ({ page }) => {
  const target = await review("pending");
  await admin.signIn(page);
  await open(page, target.name);
  await expect(row(page, target.name)).toBeVisible();
  // The other moderator verifies it while this page still lists it as pending.
  await pool.query("UPDATE reviews SET status = 'verified', verified_at = now(), moderated_at = now(), moderated_by = $2 WHERE id = $1", [target.id, userIds[0]]);
  await row(page, target.name).getByRole("button", { name: /Actions for/ }).click();
  await page.getByRole("menuitem", { name: "Reject" }).click();
  const dialog = page.getByRole("dialog", { name: "Reject this review?" });
  await dialog.getByLabel(/Reason/).fill("Too late");
  await dialog.getByRole("button", { name: "Reject review" }).click();
  await expect(toastText(page).first()).toContainText("This review was already moderated");
  await expect(dialog).toHaveCount(0);
  await expect(row(page, target.name)).toHaveCount(0);
  expect((await statusOf(target.id)).status).toBe("verified");
});

test("another error keeps the dialog open with the typed reason", async ({ page }) => {
  const target = await review("pending");
  await admin.signIn(page);
  await open(page, target.name);
  await page.route(/\/api\/v1\/admin\/reviews\/[^/]+\/reject$/, (route) => route.fulfill({ status: 500, json: { statusCode: 500, data: { code: "internal_error" } } }));
  await row(page, target.name).getByRole("button", { name: /Actions for/ }).click();
  await page.getByRole("menuitem", { name: "Reject" }).click();
  const dialog = page.getByRole("dialog", { name: "Reject this review?" });
  await dialog.getByLabel(/Reason/).fill("Keep me");
  await dialog.getByRole("button", { name: "Reject review" }).click();
  await expect(toastText(page).first()).toContainText("could not be updated");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByLabel(/Reason/)).toHaveValue("Keep me");
  await expect(dialog.getByRole("button", { name: "Reject review" })).toBeEnabled();
  expect((await statusOf(target.id)).status).toBe("pending");
});

test("an admin's own review offers no action, and a direct request is refused with own_review", async ({ page }) => {
  const own = await review("pending", { ownerId: adminUserId });
  await admin.signIn(page);
  await open(page, own.name);
  await expect(row(page, own.name)).toBeVisible();
  await expect(row(page, own.name).getByRole("button", { name: /Actions for/ })).toHaveCount(0);
  await row(page, own.name).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.locator('[data-slot="review-actions-footer"]')).toHaveCount(0);
  await page.keyboard.press("Escape");
  const result = await page.evaluate(async (id) => {
    const response = await fetch(`/api/v1/admin/reviews/${id}/verify`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    return { status: response.status, body: await response.json() };
  }, own.id);
  expect([result.status, result.body.data.code]).toEqual([403, "own_review"]);
  expect((await statusOf(own.id)).status).toBe("pending");
});

test("each tab offers the right actions: Pending two, Verified one, Rejected and Hidden none", async ({ page }) => {
  const pending = await review("pending");
  const verified = await review("verified");
  const rejected = await review("rejected");
  const hidden = await review("hidden");
  await admin.signIn(page);
  for (const [status, target, items] of [["pending", pending, ["Open", "Verify", "Reject"]], ["verified", verified, ["Open", "Hide"]]] as const) {
    await open(page, target.name, status);
    await row(page, target.name).getByRole("button", { name: /Actions for/ }).click();
    await expect(page.getByRole("menuitem")).toHaveText(items);
    await page.keyboard.press("Escape");
  }
  for (const [status, target] of [["rejected", rejected], ["hidden", hidden]] as const) {
    await open(page, target.name, status);
    await expect(row(page, target.name)).toBeVisible();
    await expect(page.getByRole("button", { name: /Actions for/ })).toHaveCount(0);
  }
});

for (const locale of ["fa", "en"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    for (const [size, viewport] of [["1440", { width: 1440, height: 900 }], ["390", { width: 390, height: 844 }]] as const) {
      test(`${locale} · ${scheme} · ${size}px: the Sheet with its footer and the reason dialog pass axe`, async ({ page }) => {
        test.setTimeout(90_000);
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize(viewport);
        const target = await review("pending");
        await admin.signIn(page);
        await open(page, target.name, "pending", locale);
        // The search narrows the list to this one review; its perfume is shown by its Persian name in fa.
        await expect(page.locator("tbody tr")).toHaveCount(1);
        // Click the review text: the centre of a narrow row can land on the perfume link instead.
        await page.locator("tbody tr p.line-clamp-2").first().click();
        await expect(page.locator('[data-slot="review-actions-footer"]')).toBeVisible();
        const scan = async (name: string) => {
          await expect(page.locator("html")).toHaveAttribute("dir", locale === "fa" ? "rtl" : "ltr");
          const results = await new AxeBuilder({ page }).disableRules(["color-contrast"]).analyze();
          expect(results.violations.map((v) => `${name} — ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
        };
        await scan("sheet with actions");
        await page.locator('[data-slot="review-actions-footer"] button').nth(1).click(); // Reject
        await expect(page.locator('[data-slot="review-reason-dialog"]')).toBeVisible();
        await page.locator('[data-slot="review-reason-dialog"] button[type="submit"]').click();
        await expect(page.locator('[data-slot="review-reason-dialog"] [role="alert"]')).toBeVisible();
        await scan("reason dialog with an error");
      });
    }
  }
}
