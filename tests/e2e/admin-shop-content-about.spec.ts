import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import sharp from "sharp";
import type { Locator, Page } from "@playwright/test";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";

// The admin Shop content page's About tab through the real server (admin-shop-content spec "About tab", "Saving, last
// editor and stale saves"): publishing a full document, a half-filled language, the link policy in the editor's
// dialog, highlight add/remove/reorder, the hero upload with its alt rules and the 3:4 arch preview, replacing and
// removing it, a stale save, the discard guard, the API guard and axe in both locales and colour schemes. The About
// record is one shared row, so each test starts from the empty record and the run restores the original.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial", timeout: 90_000 });

let editor: AdminAccount;
let outsider: AdminAccount;
let pool: pg.Pool;
let original: { about: Record<string, unknown>; highlights: Record<string, unknown>[] };

const SAME_ORIGIN = { "sec-fetch-site": "same-origin" };
const origin = () => new URL(process.env.PLAYWRIGHT_BASE_URL ?? "http://127.0.0.1:3000").origin;
const API = "/api/v1/admin/shop-content/about";
const PATH = "/en/admin/shop-content";
const EXCERPT_FA = "خانه‌ای از عطرهای آرام که با دقت ساخته می‌شوند.";
const EXCERPT_EN = "A house of quiet perfumes, made with care in Tehran.";

const resetAbout = async () => {
  await pool.query("UPDATE shop_about SET hero_image_media_object_id = NULL, hero_image_alt_fa = NULL, hero_image_alt_en = NULL WHERE id = 1");
  await pool.query("DELETE FROM shop_about_highlights");
  await pool.query("UPDATE shop_about SET excerpt_fa = NULL, excerpt_en = NULL, body_html_fa = NULL, body_html_en = NULL, updated_by = NULL, updated_at = now() WHERE id = 1");
};

test.beforeAll(async () => {
  editor = await createAdminAccount("+989125550431", { permissions: ["manage-shop-content"] });
  outsider = await createAdminAccount("+989125550432", { permissions: ["view-orders"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  original = {
    about: (await pool.query("SELECT * FROM shop_about WHERE id = 1")).rows[0],
    highlights: (await pool.query("SELECT * FROM shop_about_highlights ORDER BY position")).rows,
  };
});
test.afterAll(async () => {
  if (original?.about) {
    const a = original.about;
    await resetAbout();
    await pool.query("UPDATE shop_about SET excerpt_fa = $1, excerpt_en = $2, body_html_fa = $3, body_html_en = $4, hero_image_media_object_id = $5, hero_image_alt_fa = $6, hero_image_alt_en = $7, updated_at = $8, updated_by = NULL WHERE id = 1", [
      a.excerpt_fa, a.excerpt_en, a.body_html_fa, a.body_html_en, a.hero_image_media_object_id, a.hero_image_alt_fa, a.hero_image_alt_en, a.updated_at,
    ]);
    for (const row of original.highlights) {
      await pool.query("INSERT INTO shop_about_highlights (position, title_fa, title_en, line_fa, line_en) VALUES ($1, $2, $3, $4, $5)", [row.position, row.title_fa, row.title_en, row.line_fa, row.line_en]);
    }
  }
  await pool?.end();
  for (const account of [editor, outsider]) await account?.cleanup();
});
test.beforeEach(() => resetAbout());

const tab = (page: Page) => page.locator('[data-slot="about-tab"]');
const field = (page: Page, id: string) => page.locator(`#about-${id}`);
const saveButton = (page: Page) => tab(page).locator('[data-slot="about-save"]');
const toastText = (page: Page, text: string) => page.locator("[data-sonner-toast]").filter({ hasText: text });
const body = (page: Page, lang: "Fa" | "En") => page.locator(`#about-bodyHtml${lang}`);
const open = async (page: Page, path = PATH) => {
  await gotoHydrated(page, path);
  await expect(page.locator("h1")).toBeVisible();
  await expect(page.locator('[data-slot="about-skeleton"]')).toHaveCount(0);
  await expect(field(page, "excerptFa")).toBeVisible();
  await expect(body(page, "En")).toBeVisible();
};
const settle = async (page: Page) => {
  await page.mouse.move(0, 0);
  await expect(page.locator("[data-sonner-toast]")).toHaveCount(0, { timeout: 15_000 });
};
const hasFocus = (locator: Locator) => locator.evaluate((element) => element === document.activeElement);
const type = async (page: Page, lang: "Fa" | "En", text: string) => {
  await body(page, lang).click();
  await page.keyboard.type(text);
};
const fillText = async (page: Page) => {
  await field(page, "excerptFa").fill(EXCERPT_FA);
  await field(page, "excerptEn").fill(EXCERPT_EN);
  await type(page, "Fa", "داستان ما از یک کارگاه کوچک آغاز شد.");
  await type(page, "En", "Our story began in a small workshop.");
};
const addHighlight = async (page: Page, n: number) => {
  await tab(page).locator('[data-slot="add-highlight"]').click();
  const i = (await tab(page).locator('[data-slot="highlight-row"]').count()) - 1;
  await field(page, `highlights-${i}-titleFa`).fill(`عنوان ${n}`);
  await field(page, `highlights-${i}-titleEn`).fill(`Title ${n}`);
  await field(page, `highlights-${i}-lineFa`).fill(`خط ${n}`);
  await field(page, `highlights-${i}-lineEn`).fill(`Line ${n}`);
};
const png = (width: number, height: number) => sharp({ create: { width, height, channels: 3, background: { r: 120, g: 60, b: 90 } } }).png().toBuffer();
const upload = async (page: Page, width = 600, height = 800) => {
  await page.locator("#about-hero-input").setInputFiles({ name: "hero.png", mimeType: "image/png", buffer: await png(width, height) });
  await expect(page.locator("#about-hero-alt-fa")).toBeVisible({ timeout: 20_000 });
};
const stored = async () => (await pool.query("SELECT * FROM shop_about WHERE id = 1")).rows[0];

test.describe("guard", () => {
  test("a guest gets 401 and an admin without the key 403 from the About API, always private no-store", async ({ page, request }) => {
    const guest = await request.get(`${origin()}${API}`);
    expect([guest.status(), guest.headers()["cache-control"]]).toEqual([401, "private, no-store"]);
    await outsider.signIn(page);
    await gotoHydrated(page, "/en");
    const get = await page.request.get(`${origin()}${API}`);
    const put = await page.request.fetch(`${origin()}${API}`, { method: "PUT", headers: { "content-type": "application/json", ...SAME_ORIGIN }, data: {} });
    expect([get.status(), put.status()]).toEqual([403, 403]);
  });
});

test.describe("page", () => {
  test("About is the first and default tab, with cards in order, Persian first with explicit direction, and View page links", async ({ page }) => {
    await editor.signIn(page);
    await open(page);
    await expect(page.getByRole("tab").first()).toHaveText("About");
    await expect(page.getByRole("tab", { name: "About" })).toHaveAttribute("aria-selected", "true");
    const slots = await tab(page).locator('[data-slot^="about-card-"]').evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-slot")));
    expect(slots).toEqual(["about-card-intro", "about-card-hero", "about-card-highlights", "about-card-body"]);
    await expect(field(page, "excerptFa")).toHaveAttribute("dir", "rtl");
    await expect(field(page, "excerptEn")).toHaveAttribute("dir", "ltr");
    await expect(body(page, "Fa")).toHaveAttribute("dir", "rtl");
    await expect(body(page, "En")).toHaveAttribute("dir", "ltr");
    await expect(tab(page).locator('[data-slot="status-badge"]')).toHaveText("Not published yet");
    await expect(saveButton(page)).toBeDisabled();
    await expect(tab(page).locator('[data-slot="publish-note"]')).toContainText("both languages at once");
    const fa = tab(page).locator('[data-slot="view-page-fa"]');
    const en = tab(page).locator('[data-slot="view-page-en"]');
    expect([await fa.getAttribute("href"), await fa.getAttribute("target")]).toEqual(["/about", "_blank"]);
    expect([await en.getAttribute("href"), await en.getAttribute("target")]).toEqual(["/en/about", "_blank"]);
  });

  test("the excerpt counter is live against 20 to 400", async ({ page }) => {
    await editor.signIn(page);
    await open(page);
    await expect(tab(page).locator('[data-slot="excerpt-counter-en"]')).toHaveText("0 / 400");
    await field(page, "excerptEn").fill("  hello  ");
    await expect(tab(page).locator('[data-slot="excerpt-counter-en"]')).toHaveText("5 / 400");
    await saveButton(page).click();
    await expect(page.locator("#about-excerptEn-error")).toHaveText("Use at least 20 characters.");
  });

  test("a load error shows a block with Retry, and a slow load shows the skeleton", async ({ page }) => {
    await editor.signIn(page);
    await page.route(`**${API}`, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1200));
      await route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ statusCode: 500, data: { code: "internal_error" } }) });
    });
    await gotoHydrated(page, PATH);
    await expect(page.locator('[data-slot="about-skeleton"]')).toBeVisible();
    await expect(page.locator('[data-slot="about-error"]')).toBeVisible();
    await page.unroute(`**${API}`);
    await page.locator('[data-slot="about-error"]').getByRole("button", { name: "Try again" }).click();
    await expect(field(page, "excerptFa")).toBeVisible();
  });
});

test.describe("publishing", () => {
  test("a full document publishes both languages, the badge turns Published and one audit event records the first publish", async ({ page }) => {
    await editor.signIn(page);
    await open(page);
    const before = Number((await pool.query("SELECT count(*) FROM admin_audit_events WHERE action = 'shop_about.update'")).rows[0].count);
    await fillText(page);
    await addHighlight(page, 1);
    await expect(page.locator('[data-slot="tab-about"] [data-slot="dirty-dot"]')).toBeVisible();
    await saveButton(page).click();
    await expect(toastText(page, "About page published")).toBeVisible();
    await expect(tab(page).locator('[data-slot="status-badge"]')).toHaveText("Published");
    await expect(saveButton(page)).toBeDisabled();
    await expect(page.locator('[data-slot="tab-about"] [data-slot="dirty-dot"]')).toHaveCount(0);
    const row = await stored();
    expect([row.excerpt_fa, row.excerpt_en]).toEqual([EXCERPT_FA, EXCERPT_EN]);
    expect(row.body_html_en).toBe("<p>Our story began in a small workshop.</p>");
    expect(row.body_html_fa).toContain("داستان ما");
    expect((await pool.query("SELECT title_en FROM shop_about_highlights")).rows).toEqual([{ title_en: "Title 1" }]);
    const audit = (await pool.query("SELECT change_summary FROM admin_audit_events WHERE action = 'shop_about.update' ORDER BY created_at DESC LIMIT 1")).rows[0].change_summary;
    expect(audit.firstPublish).toBe(true);
    expect(JSON.stringify(audit)).not.toContain("workshop");
    expect(Number((await pool.query("SELECT count(*) FROM admin_audit_events WHERE action = 'shop_about.update'")).rows[0].count)).toBe(before + 1);
    await open(page);
    await expect(saveButton(page)).toBeDisabled(); // what the editor shows round-trips, so a reload is not "changed"
    await expect(body(page, "En")).toContainText("Our story began");
  });

  test("a half-filled language is rejected with a field error on that body, focus on the first invalid field, and the record unchanged", async ({ page }) => {
    await editor.signIn(page);
    await open(page);
    await field(page, "excerptFa").fill(EXCERPT_FA);
    await field(page, "excerptEn").fill(EXCERPT_EN);
    await type(page, "Fa", "فقط فارسی");
    await saveButton(page).click();
    await expect(page.locator("#about-bodyHtmlEn-error")).toHaveText("This field is required.");
    await expect(toastText(page, "Some fields need attention.")).toBeVisible();
    await expect.poll(() => hasFocus(body(page, "En"))).toBe(true);
    expect((await stored()).excerpt_en).toBeNull();
  });

  test("the server refuses a body with a script or a relative link as unsupported_content and keeps the stored body", async ({ page }) => {
    await editor.signIn(page);
    await gotoHydrated(page, "/en");
    const current = await (await page.request.get(`${origin()}${API}`)).json();
    const send = async (html: string) =>
      page.request.fetch(`${origin()}${API}`, {
        method: "PUT",
        headers: { "content-type": "application/json", ...SAME_ORIGIN },
        data: { excerptFa: EXCERPT_FA, excerptEn: EXCERPT_EN, bodyHtmlFa: "<p>سلام</p>", bodyHtmlEn: html, highlights: [], expectedUpdatedAt: current.updatedAt },
      });
    for (const html of ["<p>x</p><script>alert(1)</script>", '<p><a href="/relative">x</a></p>']) {
      const response = await send(html);
      expect([response.status(), (await response.json()).data.code]).toEqual([422, "unsupported_content"]);
    }
    expect((await stored()).body_html_en).toBeNull();
  });
});

test.describe("body editor and link policy", () => {
  test("the toolbar has named buttons with pressed state: headings, lists, link, undo and redo; no bold or italic", async ({ page }) => {
    await editor.signIn(page);
    await open(page);
    const toolbar = tab(page).locator('[data-slot="rich-toolbar"]').nth(1);
    for (const name of ["Heading 2", "Heading 3", "Bulleted list", "Numbered list", "Link", "Undo", "Redo"]) await expect(toolbar.getByRole("button", { name })).toBeVisible();
    await expect(toolbar.getByRole("button", { name: /bold|italic/i })).toHaveCount(0);
    await expect(toolbar.getByRole("button", { name: "Undo" })).toBeDisabled();
    await body(page, "En").click();
    await toolbar.getByRole("button", { name: "Heading 2" }).click();
    await expect(body(page, "En")).toBeFocused(); // the editor takes focus back after a tool, a frame later
    await page.keyboard.type("Craft");
    await expect(toolbar.getByRole("button", { name: "Heading 2" })).toHaveAttribute("aria-pressed", "true");
    await expect(body(page, "En").locator("h2")).toHaveText("Craft");
    await page.keyboard.press("Enter");
    await toolbar.getByRole("button", { name: "Bulleted list" }).click();
    await expect(body(page, "En")).toBeFocused();
    await page.keyboard.type("one");
    await expect(body(page, "En").locator("ul > li")).toHaveText("one");
    await toolbar.getByRole("button", { name: "Undo" }).click();
    await expect(toolbar.getByRole("button", { name: "Redo" })).toBeEnabled();
    // Pasted formatting the schema does not know is dropped.
    await page.evaluate(() => {
      const target = document.querySelector("#about-bodyHtmlEn")!;
      const data = new DataTransfer();
      data.setData("text/html", "<p><strong>bold</strong> <em>it</em> <span style=\"color:red\">red</span> <img src=x onerror=alert(1)></p>");
      target.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    });
    await expect(body(page, "En")).toContainText("bold it red");
    await expect(body(page, "En").locator("strong, em, span, img")).toHaveCount(0);
  });

  const LINK_CASES: [string, string, boolean][] = [
    ["https", "https://example.com/story", true],
    ["http", "http://example.com", true],
    ["mailto", "mailto:hello@shop.example", true],
    ["tel", "tel:+982112345678", true],
    ["javascript", "javascript:alert(1)", false],
    ["data", "data:text/html,<b>x</b>", false],
    ["relative", "/about", false],
    ["protocol-relative", "//evil.example/x", false],
    ["with a space", "https://exa mple.com", false],
  ];
  for (const [name, url, ok] of LINK_CASES) {
    test(`link policy: ${name} ${ok ? "is applied" : "shows an inline error and applies nothing"}`, async ({ page }) => {
      await editor.signIn(page);
      await open(page);
      await type(page, "En", "Read more");
      await page.keyboard.press("Control+A");
      await tab(page).locator('[data-slot="rich-toolbar"]').nth(1).getByRole("button", { name: "Link" }).click();
      const dialog = page.getByRole("dialog");
      await dialog.locator('[data-slot="link-input"]').fill(url);
      await dialog.locator('[data-slot="link-apply"]').click();
      if (ok) {
        await expect(dialog).toHaveCount(0);
        await expect(body(page, "En").locator("a")).toHaveAttribute("href", url);
      } else {
        await expect(dialog.locator('[data-slot="link-error"]')).toBeVisible();
        await expect(dialog.locator('[data-slot="link-input"]')).toHaveAttribute("aria-invalid", "true");
        await page.keyboard.press("Escape");
        await expect(body(page, "En").locator("a")).toHaveCount(0);
      }
    });
  }

  test("a link can be removed from the dialog, and an empty selection inserts the address as the link text", async ({ page }) => {
    await editor.signIn(page);
    await open(page);
    const link = tab(page).locator('[data-slot="rich-toolbar"]').nth(1).getByRole("button", { name: "Link" });
    await body(page, "En").click();
    await link.click();
    await page.getByRole("dialog").locator('[data-slot="link-input"]').fill("https://example.com");
    await page.getByRole("dialog").locator('[data-slot="link-apply"]').click();
    await expect(body(page, "En").locator("a")).toHaveText("https://example.com");
    await expect(body(page, "En")).toBeFocused();
    await page.keyboard.press("ArrowLeft"); // inside the link, where the tool reads its address
    await link.click();
    await expect(page.getByRole("dialog").locator('[data-slot="link-input"]')).toHaveValue("https://example.com");
    await page.getByRole("dialog").locator('[data-slot="link-remove"]').click();
    await expect(body(page, "En").locator("a")).toHaveCount(0);
  });
});

test.describe("highlights", () => {
  test("add up to three (Add hides at three), reorder, remove, and the saved order and count are what show", async ({ page }) => {
    await editor.signIn(page);
    await open(page);
    await fillText(page);
    await addHighlight(page, 1);
    await addHighlight(page, 2);
    await addHighlight(page, 3);
    await expect(tab(page).locator('[data-slot="add-highlight"]')).toHaveCount(0);
    const rows = tab(page).locator('[data-slot="highlight-row"]');
    await rows.nth(2).locator('[data-slot="highlight-up"]').click();
    await rows.nth(1).locator('[data-slot="highlight-up"]').click();
    await expect(field(page, "highlights-0-titleEn")).toHaveValue("Title 3");
    await rows.nth(1).locator('[data-slot="highlight-remove"]').click();
    await expect(rows).toHaveCount(2);
    await expect(tab(page).locator('[data-slot="add-highlight"]')).toBeVisible();
    await expect(rows.first().locator('[data-slot="highlight-up"]')).toBeDisabled();
    await saveButton(page).click();
    await expect(toastText(page, "About page published")).toBeVisible();
    expect((await pool.query("SELECT title_en FROM shop_about_highlights ORDER BY position")).rows.map((r) => r.title_en)).toEqual(["Title 3", "Title 2"]);
  });

  test("a highlight missing any of its four texts shows field errors and nothing is saved", async ({ page }) => {
    await editor.signIn(page);
    await open(page);
    await fillText(page);
    await tab(page).locator('[data-slot="add-highlight"]').click();
    await field(page, "highlights-0-titleFa").fill("عنوان");
    await saveButton(page).click();
    for (const id of ["titleEn", "lineFa", "lineEn"]) await expect(page.locator(`#about-highlights-0-${id}-error`)).toHaveText("This field is required.");
    await expect.poll(() => hasFocus(field(page, "highlights-0-titleEn"))).toBe(true);
    expect((await stored()).excerpt_fa).toBeNull();
  });
});

test.describe("hero image", () => {
  test("upload shows the 3:4 arch preview and the hint; both alts are required; a full save attaches it; the 1200 px cap applies", async ({ page }) => {
    await editor.signIn(page);
    await open(page);
    await expect(tab(page).locator('[data-slot="about-card-hero"]')).toContainText("Portrait photos work best");
    await fillText(page);
    await upload(page, 1800, 2400);
    const box = await tab(page).locator('[data-slot="arch-preview"]').boundingBox();
    expect(Math.abs(box!.width / box!.height - 0.75)).toBeLessThan(0.01);
    // Fully rounded top (an arch) and a 2 rem bottom, like the public hero.
    const radii = await tab(page).locator('[data-slot="arch-preview"]').evaluate((el) => [parseFloat(getComputedStyle(el).borderTopLeftRadius), getComputedStyle(el).borderBottomLeftRadius]);
    expect(radii[0]).toBeGreaterThanOrEqual(box!.width / 2);
    expect(radii[1]).toBe("32px");
    await page.locator("#about-hero-alt-fa").fill("تصویر کارگاه");
    await saveButton(page).click();
    await expect(page.locator("#about-hero-alt-en-error")).toHaveText("This field is required.");
    expect((await stored()).excerpt_fa).toBeNull();
    await page.locator("#about-hero-alt-en").fill("The workshop");
    await saveButton(page).click();
    await expect(toastText(page, "About page published")).toBeVisible();
    const row = await stored();
    expect([row.hero_image_alt_fa, row.hero_image_alt_en]).toEqual(["تصویر کارگاه", "The workshop"]);
    const media = (await pool.query("SELECT width, height FROM media_objects WHERE id = $1", [row.hero_image_media_object_id])).rows[0];
    expect([media.width, media.height]).toEqual([900, 1200]);
    await open(page);
    await expect(saveButton(page)).toBeDisabled();
    await expect(tab(page).locator('[data-slot="arch-preview"] img')).toHaveAttribute("src", /.+/);
  });

  test("replacing the image keeps the alts to re-enter, and removing it clears the image and both alts", async ({ page }) => {
    await editor.signIn(page);
    await open(page);
    await fillText(page);
    await upload(page);
    await page.locator("#about-hero-alt-fa").fill("الف");
    await page.locator("#about-hero-alt-en").fill("a");
    await saveButton(page).click();
    await expect(toastText(page, "About page published")).toBeVisible();
    await settle(page);
    const first = (await stored()).hero_image_media_object_id;
    await page.locator("#about-hero-input").setInputFiles({ name: "second.png", mimeType: "image/png", buffer: await png(500, 700) });
    await expect(page.locator("#about-hero-alt-fa")).toHaveValue("");
    await page.locator("#about-hero-alt-fa").fill("ب");
    await page.locator("#about-hero-alt-en").fill("b");
    await saveButton(page).click();
    await expect(toastText(page, "About page published")).toBeVisible();
    await settle(page);
    const second = await stored();
    expect(second.hero_image_media_object_id).not.toBe(first);
    expect(second.hero_image_alt_en).toBe("b");
    await tab(page).getByRole("button", { name: "Remove image" }).click();
    await expect(tab(page).locator('[data-slot="arch-preview"]')).toHaveCount(0);
    await saveButton(page).click();
    await expect(toastText(page, "About page published")).toBeVisible();
    const gone = await stored();
    expect([gone.hero_image_media_object_id, gone.hero_image_alt_fa, gone.hero_image_alt_en]).toEqual([null, null, null]);
  });
});

test.describe("unsaved edits and stale saves", () => {
  test("typed text survives a tab switch with the dot shown, and leaving asks first", async ({ page }) => {
    await editor.signIn(page);
    await open(page);
    await field(page, "excerptEn").fill(EXCERPT_EN);
    await page.getByRole("tab", { name: "Contact" }).click();
    await expect(page.locator('[data-slot="tab-about"] [data-slot="dirty-dot"]')).toBeVisible();
    await page.getByRole("tab", { name: "About" }).click();
    await expect(field(page, "excerptEn")).toHaveValue(EXCERPT_EN);
    const away = page.locator('a[href="/en/admin"]').first();
    await away.click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toContainText("Discard unsaved changes?");
    await dialog.getByRole("button", { name: "Keep editing" }).click();
    await expect(page).toHaveURL(/shop-content/);
    await expect(field(page, "excerptEn")).toHaveValue(EXCERPT_EN);
    await away.click();
    await dialog.getByRole("button", { name: "Discard" }).click();
    await expect(page).not.toHaveURL(/shop-content/);
  });

  test("a stale save keeps the typed text, shows Reload and keeps Save disabled until Reload", async ({ page }) => {
    await editor.signIn(page);
    await open(page);
    await fillText(page);
    await pool.query("UPDATE shop_about SET excerpt_en = 'Someone else wrote this excerpt first.', excerpt_fa = 'متن دیگری که زودتر ذخیره شد', body_html_fa = '<p>الف</p>', body_html_en = '<p>a</p>', updated_at = clock_timestamp() WHERE id = 1");
    await saveButton(page).click();
    await expect(tab(page).locator('[data-slot="stale-notice"]')).toBeVisible();
    await expect(field(page, "excerptEn")).toHaveValue(EXCERPT_EN);
    await expect(saveButton(page)).toBeDisabled();
    await tab(page).locator('[data-slot="stale-notice"]').getByRole("button", { name: "Reload" }).click();
    await expect(field(page, "excerptEn")).toHaveValue("Someone else wrote this excerpt first.");
    await expect(tab(page).locator('[data-slot="stale-notice"]')).toHaveCount(0);
    await expect(saveButton(page)).toBeDisabled();
  });
});

for (const locale of ["fa", "en"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    test(`${locale} · ${scheme}: the About tab passes axe, empty, filled, with errors, with a hero and stale`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await editor.signIn(page);
      const prefix = locale === "en" ? "/en" : "";
      const scan = async (name: string) => {
        await expect(page.locator("html")).toHaveAttribute("dir", locale === "fa" ? "rtl" : "ltr");
        const results = await new AxeBuilder({ page }).disableRules(["color-contrast"]).analyze();
        expect(results.violations.map((v) => `${name} — ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
      };
      await open(page, `${prefix}/admin/shop-content`);
      await scan("empty");
      await field(page, "excerptEn").fill("short");
      await addHighlight(page, 1);
      await upload(page);
      await saveButton(page).click();
      await expect(page.locator("#about-excerptEn-error")).toBeVisible();
      await scan("validation errors, hero and highlight");
      await settle(page);
      await fillText(page);
      await page.locator("#about-hero-alt-fa").fill("الف");
      await page.locator("#about-hero-alt-en").fill("a");
      await saveButton(page).click();
      await expect(page.locator("[data-sonner-toast]").first()).toBeVisible();
      await settle(page);
      await scan("saved");
      await tab(page).locator('[data-slot="rich-toolbar"]').nth(1).getByRole("button", { name: /Link|پیوند/ }).click();
      await scan("link dialog");
      await page.keyboard.press("Escape");
      await pool.query("UPDATE shop_about SET excerpt_en = 'Other excerpt written by someone else.', excerpt_fa = 'متن دیگری که زودتر ذخیره شد', body_html_fa = '<p>الف</p>', body_html_en = '<p>a</p>', updated_at = clock_timestamp() WHERE id = 1");
      await field(page, "excerptEn").fill("A late edit that should now be refused.");
      await saveButton(page).click();
      await expect(tab(page).locator('[data-slot="stale-notice"]')).toBeVisible();
      await scan("stale");
    });
  }
}
