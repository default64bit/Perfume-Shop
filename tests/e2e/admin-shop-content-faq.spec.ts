import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import type { Locator, Page } from "@playwright/test";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// The FAQ tab of the admin Shop content page through the real server (admin-shop-content spec "FAQ tab"): the guard,
// the empty state, add with validation, edit with a stale save that keeps the typed text, delete, the Move menu and
// drag reordering (each saved at once and kept after a reload), a stale order, the card view, markup shown as text,
// and axe in both locales, both colour schemes and two screen sizes. FAQ rows are shared, so each test starts from an
// empty list and the run restores the original rows. Colour contrast is left out like the other admin specs.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial", timeout: 90_000 });

let editor: AdminAccount;
let outsider: AdminAccount;
let pool: pg.Pool;
let original: Record<string, unknown>[] = [];

const SAME_ORIGIN = { "sec-fetch-site": "same-origin" };
const origin = () => new URL(process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000").origin;
const FAQ_API = "/api/v1/admin/shop-content/faqs";
const PATH = "/en/admin/shop-content?tab=faq";

test.beforeAll(async () => {
  editor = await createAdminAccount("+989125550461", { permissions: ["manage-shop-content"] });
  outsider = await createAdminAccount("+989125550462", { permissions: ["view-orders"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  original = (await pool.query("SELECT * FROM faqs ORDER BY position, id")).rows;
});
test.afterAll(async () => {
  if (pool) {
    await pool.query("DELETE FROM faqs");
    for (const row of original) {
      await pool.query("INSERT INTO faqs (id, position, question_fa, question_en, answer_fa, answer_en, created_at, updated_at) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)", [
        row.id, row.position, row.question_fa, row.question_en, row.answer_fa, row.answer_en, row.created_at, row.updated_at,
      ]);
    }
    await pool.end();
  }
  for (const account of [editor, outsider]) await account?.cleanup();
});
test.beforeEach(() => pool.query("DELETE FROM faqs"));

/** Inserts entries A, B, C... in that order and returns their ids. */
const seed = async (...labels: string[]) => {
  const ids: string[] = [];
  for (const [index, label] of labels.entries()) {
    const { rows } = await pool.query("INSERT INTO faqs (position, question_fa, question_en, answer_fa, answer_en) VALUES ($1, $2, $3, $4, $5) RETURNING id", [
      index + 1, `پرسش ${label}`, `Question ${label}`, `پاسخ ${label}`, `Answer ${label}`,
    ]);
    ids.push(rows[0].id as string);
  }
  return ids;
};
const storedOrder = async () => (await pool.query("SELECT question_en FROM faqs ORDER BY position, id")).rows.map((row) => row.question_en as string);

const tab = (page: Page) => page.locator('[data-slot="faq-tab"]');
const dialog = (page: Page) => page.locator('[data-slot="faq-dialog"]');
const items = (page: Page) => tab(page).locator('[data-slot="faq-item"]');
const shownOrder = (page: Page) => items(page).locator('[data-slot="faq-question"], [data-slot="row-card"] h2').allTextContents();
const toastText = (page: Page, text: string) => page.locator("[data-sonner-toast]").filter({ hasText: text });
const item = (page: Page, question: string) => items(page).filter({ hasText: question });
const open = async (page: Page, path = PATH) => {
  await gotoHydrated(page, path);
  await expect(page.locator("h1")).toBeVisible();
  await expect(tab(page).locator('[data-slot="faq-skeleton"]')).toHaveCount(0);
};
const openMove = async (page: Page, question: string) => item(page, question).locator('[data-slot="faq-move-trigger"]').click();
const fill = async (page: Page, values: Partial<Record<"questionFa" | "questionEn" | "answerFa" | "answerEn", string>>) => {
  for (const [field, value] of Object.entries(values)) await page.locator(`#faq-${field}`).fill(value);
};
const hasFocus = (locator: Locator) => locator.evaluate((element) => element === document.activeElement);

// Native drag and drop needs a few pointer moves between press and release for the browser to fire dragenter and dragover on the target.
async function dragGrip(page: Page, grip: Locator, target: Locator, offsetY: number) {
  const from = (await grip.boundingBox())!;
  const to = (await target.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 8, from.y + from.height / 2 + 8, { steps: 4 });
  await page.mouse.move(to.x + to.width / 2, to.y + offsetY, { steps: 12 });
  await page.mouse.move(to.x + to.width / 2 + 2, to.y + offsetY + 1, { steps: 3 });
  await page.mouse.up();
}

test.describe("guard", () => {
  test("a guest gets 401 and an admin without the key 403 from every FAQ route", async ({ page, request }) => {
    expect((await request.get(`${origin()}${FAQ_API}`)).status()).toBe(401);
    await outsider.signIn(page);
    await gotoHydrated(page, "/en");
    const json = { "content-type": "application/json", ...SAME_ORIGIN };
    const statuses = await Promise.all([
      page.request.get(`${origin()}${FAQ_API}`),
      page.request.post(`${origin()}${FAQ_API}`, { headers: json, data: {} }),
      page.request.fetch(`${origin()}${FAQ_API}/order`, { method: "PUT", headers: json, data: { ids: [] } }),
    ]);
    expect(statuses.map((response) => response.status())).toEqual([403, 403, 403]);
  });
});

test.describe("list", () => {
  test("starts empty with Add question, and the FAQ tab is in the URL", async ({ page }) => {
    await editor.signIn(page);
    await open(page);
    await expect(page.locator('[data-slot="tab-faq"]')).toHaveAttribute("aria-selected", "true");
    await expect(page.getByText("No questions yet")).toBeVisible();
    await expect(tab(page).locator('[data-slot="faq-toolbar"]')).toHaveCount(0);
    await expect(tab(page).locator('[data-slot="faq-add"]')).toBeVisible();
  });

  test("adds a question at the end after validating both languages, and focuses the first invalid field", async ({ page }) => {
    await seed("A", "B");
    await editor.signIn(page);
    await open(page);
    await expect(tab(page).locator('[data-slot="faq-count"]')).toHaveText("2 questions");
    await tab(page).locator('[data-slot="faq-add"]').click();
    await expect(page.locator('[data-slot="tab-faq"] [data-slot="dirty-dot"]')).toHaveCount(0);
    await fill(page, { questionFa: "پرسش تازه", questionEn: "A new question", answerFa: "پاسخ تازه" });
    await expect(page.locator('[data-slot="tab-faq"] [data-slot="dirty-dot"]')).toHaveCount(1);
    await dialog(page).locator('[data-slot="faq-save"]').click();
    await expect(dialog(page).getByText("This field is required.")).toBeVisible();
    expect(await hasFocus(page.locator("#faq-answerEn"))).toBe(true);
    await fill(page, { answerEn: "First line\nSecond line" });
    await dialog(page).locator('[data-slot="faq-save"]').click();
    await expect(toastText(page, "Question added")).toBeVisible();
    await expect(dialog(page)).toHaveCount(0);
    expect(await shownOrder(page)).toEqual(["Question A", "Question B", "A new question"]);
    expect(await storedOrder()).toEqual(["Question A", "Question B", "A new question"]);
    await expect(page.locator('[data-slot="tab-faq"] [data-slot="dirty-dot"]')).toHaveCount(0);
  });

  test("shows a counter and refuses a question over 200 characters", async ({ page }) => {
    await editor.signIn(page);
    await open(page);
    await tab(page).locator('[data-slot="faq-add"]').click();
    await fill(page, { questionFa: "پ", questionEn: "q".repeat(201), answerFa: "پاسخ", answerEn: "Answer" });
    await expect(page.locator("#faq-questionEn-counter")).toHaveText("201 / 200");
    await dialog(page).locator('[data-slot="faq-save"]').click();
    await expect(dialog(page).getByText("Use at most 200 characters.")).toBeVisible();
    expect(await storedOrder()).toEqual([]);
  });

  test("edits an entry; a stale save keeps the typed text and waits for Reload", async ({ page }) => {
    const [id] = await seed("A");
    await editor.signIn(page);
    await open(page);
    await item(page, "Question A").locator('[data-slot="faq-actions-trigger"]').click();
    await page.locator('[data-slot="faq-edit"]').click();
    await expect(dialog(page).locator('[data-slot="faq-save"]')).toBeDisabled();
    await fill(page, { answerEn: "My answer" });
    // Another admin saves first.
    await pool.query("UPDATE faqs SET answer_en = 'Their answer', updated_at = clock_timestamp() WHERE id = $1", [id]);
    await dialog(page).locator('[data-slot="faq-save"]').click();
    await expect(dialog(page).locator('[data-slot="stale-notice"]')).toContainText("Someone else changed this");
    await expect(page.locator("#faq-answerEn")).toHaveValue("My answer");
    await expect(dialog(page).locator('[data-slot="faq-save"]')).toBeDisabled();
    await dialog(page).getByRole("button", { name: "Reload" }).click();
    await expect(page.locator("#faq-answerEn")).toHaveValue("Their answer");
    await fill(page, { answerEn: "Final answer" });
    await dialog(page).locator('[data-slot="faq-save"]').click();
    await expect(toastText(page, "Question saved")).toBeVisible();
    expect((await pool.query("SELECT answer_en FROM faqs WHERE id = $1", [id])).rows[0].answer_en).toBe("Final answer");
  });

  test("deletes after confirming; deleting the last one shows the empty state", async ({ page }) => {
    await seed("A", "B");
    await editor.signIn(page);
    await open(page);
    for (const question of ["Question A", "Question B"]) {
      await item(page, question).locator('[data-slot="faq-actions-trigger"]').click();
      await page.locator('[data-slot="faq-delete"]').click();
      await expect(page.getByRole("alertdialog")).toContainText(`“${question}” is removed from the home page at once.`);
      await page.locator('[data-slot="faq-delete-confirm"]').click();
      await expect(item(page, question)).toHaveCount(0);
    }
    await expect(page.getByText("No questions yet")).toBeVisible();
    expect(await storedOrder()).toEqual([]);
  });

  test("shows markup in a question as literal text", async ({ page }) => {
    await pool.query("INSERT INTO faqs (position, question_fa, question_en, answer_fa, answer_en) VALUES (1, 'پ', '<img src=x onerror=alert(1)>', 'پ', '<b>bold</b>')");
    await editor.signIn(page);
    await open(page);
    await expect(tab(page).locator('[data-slot="faq-question"]')).toHaveText("<img src=x onerror=alert(1)>");
    await expect(tab(page).locator("img[src=x], b")).toHaveCount(0);
  });
});

test.describe("reordering", () => {
  test("the Move menu saves at once, announces the move and the order survives a reload", async ({ page }) => {
    await seed("A", "B", "C");
    await editor.signIn(page);
    await open(page);
    await openMove(page, "Question A");
    await expect(page.locator('[data-move="start"]')).toHaveAttribute("data-disabled", "");
    await page.locator('[data-move="end"]').click();
    expect(await shownOrder(page)).toEqual(["Question B", "Question C", "Question A"]);
    await expect(tab(page).locator('[data-slot="faq-status"]')).toHaveText("“Question A” moved to position 3 of 3");
    await expect.poll(storedOrder).toEqual(["Question B", "Question C", "Question A"]);
    await open(page);
    expect(await shownOrder(page)).toEqual(["Question B", "Question C", "Question A"]);
  });

  test("dragging by the grip puts an entry before the row it is dropped on the top half of", async ({ page }) => {
    await seed("A", "B", "C");
    await editor.signIn(page);
    await open(page);
    await dragGrip(page, item(page, "Question C").locator('[data-slot="faq-grip"]'), item(page, "Question A"), 4);
    await expect.poll(() => shownOrder(page)).toEqual(["Question C", "Question A", "Question B"]);
    await expect.poll(storedOrder).toEqual(["Question C", "Question A", "Question B"]);
  });

  test("a stale order shows the server's current list and explains it", async ({ page }) => {
    const [, , c] = await seed("A", "B", "C");
    await editor.signIn(page);
    await open(page);
    await pool.query("DELETE FROM faqs WHERE id = $1", [c]);
    await openMove(page, "Question A");
    await page.locator('[data-move="later"]').click();
    await expect(toastText(page, "The list changed in the meantime.")).toBeVisible();
    expect(await shownOrder(page)).toEqual(["Question A", "Question B"]);
    expect(await storedOrder()).toEqual(["Question A", "Question B"]);
  });

  test("the card view lists the same entries with no pagination, and its Move menu reorders too", async ({ page }) => {
    await seed("A", "B", "C");
    await editor.signIn(page);
    await open(page);
    await page.locator('[data-slot="view-switch"]').getByRole("button", { name: "Cards" }).click();
    await expect(tab(page).locator('[data-slot="row-card"]')).toHaveCount(3);
    await expect(tab(page).locator('[data-slot="table-pagination"]')).toHaveCount(0);
    await openMove(page, "Question C");
    await page.locator('[data-move="start"]').click();
    expect(await shownOrder(page)).toEqual(["Question C", "Question A", "Question B"]);
    await expect.poll(storedOrder).toEqual(["Question C", "Question A", "Question B"]);
  });
});

test.describe("phone width", () => {
  test("scrolls nothing sideways at 390px and stacks the dialog's languages", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seed("A", "B");
    await editor.signIn(page);
    await open(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await tab(page).locator('[data-slot="faq-add"]').click();
    const [fa, en] = await Promise.all([page.locator("#faq-questionFa").boundingBox(), page.locator("#faq-questionEn").boundingBox()]);
    expect(en!.y).toBeGreaterThan(fa!.y + fa!.height - 1);
  });
});

for (const locale of ["fa", "en"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    for (const [size, viewport] of [["1440", { width: 1440, height: 900 }], ["390", { width: 390, height: 844 }]] as const) {
      test(`${locale} · ${scheme} · ${size}px: the FAQ tab passes axe, empty, listed, as cards and with the dialog open`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize(viewport);
        await editor.signIn(page);
        const prefix = locale === "en" ? "/en" : "";
        const scan = async (name: string) => {
          await expect(page.locator("html")).toHaveAttribute("dir", locale === "fa" ? "rtl" : "ltr");
          const results = await new AxeBuilder({ page }).disableRules(["color-contrast"]).analyze();
          expect(results.violations.map((v) => `${name} — ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
        };
        await open(page, `${prefix}/admin/shop-content?tab=faq`);
        await scan("empty");
        await seed("A", "B");
        await open(page, `${prefix}/admin/shop-content?tab=faq`);
        await expect(items(page)).toHaveCount(2);
        await scan("table");
        await page.locator('[data-slot="view-switch"]').getByRole("button").nth(1).click();
        await expect(tab(page).locator('[data-slot="row-card"]')).toHaveCount(2);
        await scan("cards");
        await tab(page).locator('[data-slot="faq-add"]').click();
        await dialog(page).locator('[data-slot="faq-save"]').click();
        await expect(dialog(page).locator('[role="alert"]').first()).toBeVisible();
        await scan("dialog with errors");
      });
    }
  }
}
