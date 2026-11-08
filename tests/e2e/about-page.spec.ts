import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import type { Page } from "@playwright/test";
import { expect, test } from "./support/test";
import { fresh, gotoHydrated } from "./support/page";

// The public About page (about-page spec) through the real server and database. The spec seeds the singleton
// About record itself and restores it. Needs DATABASE_URL.
dotenv.config({ quiet: true });
test.skip(!process.env.DATABASE_URL, "DATABASE_URL is required to seed the About record");
test.describe.configure({ mode: "default" });

const PATHS = [
  { path: "/about", dir: "rtl", lang: "fa" },
  { path: "/en/about", dir: "ltr", lang: "en" },
] as const;
const HERO_KEY = "e2e-about/hero.png";
// A 1x1 PNG: the box is 3:4 from CSS, so the pixels do not matter.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

const BODY = {
  fa: "<p>داستان ما از یک کارگاه کوچک آغاز شد.</p><h2>روش کار</h2><p>هر عطر با دقت ساخته می‌شود.</p><h3>مواد</h3><ul><li>گل</li><li>چوب</li></ul><ol><li>یک</li></ol><p><a href=\"https://example.com/story\">بیشتر بخوانید</a></p>",
  en: "<p>Our story began in a small workshop.</p><h2>How we work</h2><p>Every perfume is made with care.</p><h3>Materials</h3><ul><li>Flowers</li><li>Wood</li></ul><ol><li>One</li></ol><p><a href=\"https://example.com/story\">Read more</a></p>",
};
const LONG_EXCERPT_EN = Array.from({ length: 50 }, (_, i) => `story${i}`).join(" ");
const HIGHLIGHTS = [1, 2, 3].map((n) => ({ position: n, title_fa: `ویژگی ${n}`, title_en: `Feature ${n}`, line_fa: `توضیح ${n}`, line_en: `Line ${n}` }));

let pool: pg.Pool;
let original: { about: Record<string, unknown>; highlights: Record<string, unknown>[] };

interface Seed {
  published?: boolean;
  image?: boolean;
  highlights?: number;
  excerptEn?: string;
}
async function seed({ published = true, image = false, highlights = 0, excerptEn = "A house of quiet perfumes." }: Seed = {}) {
  await pool.query("UPDATE shop_about SET hero_image_media_object_id = NULL, hero_image_alt_fa = NULL, hero_image_alt_en = NULL WHERE id = 1");
  await pool.query("DELETE FROM shop_about_highlights");
  await pool.query("DELETE FROM media_objects WHERE object_key = $1", [HERO_KEY]);
  if (!published) {
    await pool.query("UPDATE shop_about SET excerpt_fa = NULL, excerpt_en = NULL, body_html_fa = NULL, body_html_en = NULL, updated_at = now() WHERE id = 1");
    return;
  }
  await pool.query("UPDATE shop_about SET excerpt_fa = $1, excerpt_en = $2, body_html_fa = $3, body_html_en = $4, updated_at = now() WHERE id = 1", ["خانه‌ای از عطرهای آرام.", excerptEn, BODY.fa, BODY.en]);
  if (image) {
    const id = (await pool.query("INSERT INTO media_objects (bucket, object_key, mime_type, byte_size, width, height) VALUES ('public', $1, 'image/png', 100, 600, 800) RETURNING id", [HERO_KEY])).rows[0].id as string;
    await pool.query("UPDATE shop_about SET hero_image_media_object_id = $1, hero_image_alt_fa = 'تصویر کارگاه', hero_image_alt_en = 'The workshop' WHERE id = 1", [id]);
  }
  for (const row of HIGHLIGHTS.slice(0, highlights)) {
    await pool.query("INSERT INTO shop_about_highlights (position, title_fa, title_en, line_fa, line_en) VALUES ($1, $2, $3, $4, $5)", [row.position, row.title_fa, row.title_en, row.line_fa, row.line_en]);
  }
}

test.beforeAll(async () => {
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  original = {
    about: (await pool.query("SELECT * FROM shop_about WHERE id = 1")).rows[0],
    highlights: (await pool.query("SELECT * FROM shop_about_highlights ORDER BY position")).rows,
  };
});
test.afterAll(async () => {
  if (original?.about) {
    const a = original.about;
    await pool.query("UPDATE shop_about SET hero_image_media_object_id = NULL, hero_image_alt_fa = NULL, hero_image_alt_en = NULL WHERE id = 1");
    await pool.query("DELETE FROM shop_about_highlights");
    await pool.query("DELETE FROM media_objects WHERE object_key = $1", [HERO_KEY]);
    await pool.query("UPDATE shop_about SET excerpt_fa = $1, excerpt_en = $2, body_html_fa = $3, body_html_en = $4, hero_image_media_object_id = $5, hero_image_alt_fa = $6, hero_image_alt_en = $7, updated_at = $8 WHERE id = 1", [
      a.excerpt_fa, a.excerpt_en, a.body_html_fa, a.body_html_en, a.hero_image_media_object_id, a.hero_image_alt_fa, a.hero_image_alt_en, a.updated_at,
    ]);
    for (const h of original.highlights) await pool.query("INSERT INTO shop_about_highlights (position, title_fa, title_en, line_fa, line_en) VALUES ($1, $2, $3, $4, $5)", [h.position, h.title_fa, h.title_en, h.line_fa, h.line_en]);
  }
  await pool?.end();
});
test.beforeEach(async ({ page }) => {
  await page.route(`**/${HERO_KEY}*`, (route) => route.fulfill({ status: 200, contentType: "image/png", body: PNG }));
  await seed();
});

const slot = (page: Page, name: string) => page.locator(`[data-slot="${name}"]`);
const open = (page: Page, path: string) => gotoHydrated(page, path, { fresh: true });
const box = async (page: Page, name: string) => (await slot(page, name).first().boundingBox())!;

test.describe("layout", () => {
  test("full content on desktop: title and lead at the inline-start, the arch at the inline-end, three columns, body, closing link", async ({ page }) => {
    await seed({ image: true, highlights: 3 });
    await page.setViewportSize({ width: 1280, height: 900 });
    await open(page, "/en/about");
    await expect(page.locator("h1")).toHaveText("About");
    await expect(slot(page, "about-excerpt")).toHaveText("A house of quiet perfumes.");
    const [header, hero] = [await box(page, "about-header"), await box(page, "about-hero")];
    expect(hero.x).toBeGreaterThan(header.x + header.width / 2);
    expect(Math.abs(hero.width / hero.height - 3 / 4)).toBeLessThan(0.01);
    const items = await slot(page, "about-highlight").all();
    expect(items).toHaveLength(3);
    const boxes = await Promise.all(items.map((item) => item.boundingBox()));
    expect(new Set(boxes.map((b) => Math.round(b!.y))).size).toBe(1);
    expect(boxes[1]!.x).toBeGreaterThan(boxes[0]!.x);
    await expect(items[0]!).toContainText("01");
    await expect(items[2]!).toContainText("Feature 3");
    await expect(items[2]!).toContainText("Line 3");
    expect(await items[0]!.evaluate((el) => getComputedStyle(el).borderTopWidth)).toBe("1px");
    const label = page.locator('[data-slot="about-body"] > p').first();
    await expect(label).toHaveText("The house");
    await expect(label).toHaveCSS("position", "sticky");
    await expect(slot(page, "about-contact-link")).toHaveAttribute("href", "/en/contact");
  });

  test("no image and no highlights: two header columns, no image box, a single hairline", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await open(page, "/en/about");
    await expect(slot(page, "about-hero")).toHaveCount(0);
    await expect(slot(page, "about-highlights")).toHaveCount(0);
    await expect(slot(page, "about-rule")).toHaveCount(1);
    const [title, excerpt] = [await page.locator("h1").boundingBox(), await box(page, "about-excerpt")];
    expect(excerpt.x).toBeGreaterThan(title!.x + title!.width / 2);
  });

  for (const count of [1, 2] as const) {
    test(`${count} highlight${count > 1 ? "s" : ""}: ${count} column${count > 1 ? "s" : ""} on desktop, one on phones`, async ({ page }) => {
      await seed({ highlights: count });
      await page.setViewportSize({ width: 1280, height: 900 });
      await open(page, "/en/about");
      const columns = await slot(page, "about-highlights").evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length);
      expect(columns).toBe(count);
      await page.setViewportSize({ width: 390, height: 844 });
      expect(await slot(page, "about-highlights").evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length)).toBe(1);
    });
  }

  test("phone width: text first, then the centred image, nothing scrolls sideways", async ({ page }) => {
    await seed({ image: true, highlights: 3 });
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, "/en/about");
    const [title, hero] = [await page.locator("h1").boundingBox(), await box(page, "about-hero")];
    expect(hero.y).toBeGreaterThan(title!.y);
    const column = (await page.locator('[data-page="about"] header').boundingBox())!;
    expect(Math.abs(hero.x + hero.width / 2 - (column.x + column.width / 2))).toBeLessThan(2);
    expect(hero.width).toBeLessThanOrEqual(384.5);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  });

  test("Persian: RTL, Persian content and digits, the image on the left", async ({ page }) => {
    await seed({ image: true, highlights: 3 });
    await page.setViewportSize({ width: 1280, height: 900 });
    await open(page, "/about");
    await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
    await expect(slot(page, "about-excerpt")).toHaveText("خانه‌ای از عطرهای آرام.");
    await expect(slot(page, "about-highlight").first()).toContainText("۰۱");
    await expect(page.locator("body")).not.toContainText("A house of quiet perfumes.");
    const [header, hero] = [await box(page, "about-header"), await box(page, "about-hero")];
    expect(hero.x).toBeLessThan(header.x);
    await expect(slot(page, "about-hero").locator("img")).toHaveAttribute("alt", "تصویر کارگاه");
  });

  test("the body is the stored HTML, styled: lead paragraph, headings, markers, underlined links", async ({ page }) => {
    await open(page, "/en/about");
    const rich = slot(page, "about-richtext");
    await expect(rich.locator("h2")).toHaveText("How we work");
    const size = (selector: string) => rich.locator(selector).first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(await size("p:first-child")).toBeGreaterThan(await size("h2 + p"));
    expect(await size("h2")).toBeGreaterThan(await size("h3"));
    expect(await size("h3")).toBeGreaterThan(await size("h2 + p"));
    await expect(rich.locator("ul")).toHaveCSS("list-style-type", "disc");
    await expect(rich.locator("ol")).toHaveCSS("list-style-type", "decimal");
    await expect(rich.locator("a")).toHaveCSS("text-decoration-line", "underline");
    await expect(rich.locator("a")).toHaveAttribute("href", "https://example.com/story");
  });
});

test.describe("hero image", () => {
  test("loads eagerly with high priority, explicit size and a reserved 3:4 box", async ({ page }) => {
    await seed({ image: true });
    await page.setViewportSize({ width: 1280, height: 900 });
    await open(page, "/en/about");
    const img = slot(page, "about-hero").locator("img");
    await expect(img).toHaveAttribute("loading", "eager");
    await expect(img).toHaveAttribute("fetchpriority", "high");
    await expect(img).toHaveAttribute("width", "600");
    await expect(img).toHaveAttribute("height", "800");
    await expect(img).toHaveAttribute("alt", "The workshop");
    expect(await slot(page, "about-hero").evaluate((el) => getComputedStyle(el).aspectRatio)).toBe("3 / 4");
  });

  test("the arch box keeps its size before the image arrives", async ({ page }) => {
    await seed({ image: true });
    await page.setViewportSize({ width: 1280, height: 900 });
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(`**/${HERO_KEY}*`, async (route) => {
      await held;
      await route.fulfill({ status: 200, contentType: "image/png", body: PNG });
    });
    await page.goto(fresh("/en/about"), { waitUntil: "domcontentloaded" });
    await expect(slot(page, "about-hero")).toBeVisible();
    const before = await box(page, "about-hero");
    expect(before.height).toBeGreaterThan(300);
    release();
    await expect(slot(page, "about-hero").locator("img")).toHaveJSProperty("complete", true);
    const after = await box(page, "about-hero");
    expect([after.width, after.height]).toEqual([before.width, before.height]);
  });
});

test.describe("motion", () => {
  test("the wipe, the rise and the stagger are armed and run with motion allowed", async ({ page }) => {
    await seed({ image: true, highlights: 3 });
    await page.setViewportSize({ width: 1280, height: 900 });
    await open(page, "/en/about");
    await expect(slot(page, "about-hero")).toHaveCSS("transition-duration", "1.1s");
    await expect(slot(page, "about-hero")).toHaveCSS("transition-timing-function", "cubic-bezier(0, 0, 0.2, 1)");
    await expect(slot(page, "about-header")).toHaveCSS("transition-duration", "0.7s");
    await expect.poll(() => slot(page, "about-highlight").evaluateAll((els) => els.map((el) => getComputedStyle(el).transitionDelay))).toEqual(["0s", "0.09s", "0.18s"]);
    await expect(slot(page, "about-body")).toHaveCSS("transition-duration", "0.7s");
    // Revealed once seen: the arch is fully shown and the header is in place.
    await expect(slot(page, "about-hero")).toHaveCSS("clip-path", /inset\(0(px)?\)|inset\(0px\)/);
    await expect(slot(page, "about-header")).toHaveCSS("opacity", "1");
  });

  test("the hidden start state is armed on the client and the arch starts fully clipped", async ({ page }) => {
    await seed({ image: true });
    await page.setViewportSize({ width: 1280, height: 900 });
    // Never let the observer fire, so the armed (not yet revealed) state stays observable.
    await page.addInitScript(() => {
      window.IntersectionObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
        takeRecords() {
          return [];
        }
      } as unknown as typeof IntersectionObserver;
    });
    await open(page, "/en/about");
    await expect(slot(page, "about-hero")).toHaveCSS("clip-path", /inset\(100%/);
    await expect(slot(page, "about-header")).toHaveCSS("opacity", "0");
  });

  test("reduced motion: no hidden start state and no transition", async ({ page }) => {
    await seed({ image: true, highlights: 3 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize({ width: 1280, height: 900 });
    await open(page, "/en/about");
    for (const name of ["about-hero", "about-header", "about-highlight", "about-body"]) {
      const el = slot(page, name).first();
      await expect(el).toHaveCSS("transition-duration", "0s");
      await expect(el).toHaveCSS("opacity", "1");
    }
    await expect(slot(page, "about-hero")).toHaveCSS("clip-path", "none");
    await expect(slot(page, "about-header")).toHaveCSS("translate", "none");
  });

  test("the server HTML is fully visible", async ({ request }) => {
    await seed({ image: true, highlights: 2 });
    const html = await (await request.get(fresh("/en/about"))).text();
    expect(html).toContain("A house of quiet perfumes.");
    expect(html).not.toMatch(/opacity-0|inset\(100%/);
  });

  test.describe("without JavaScript", () => {
    test.use({ javaScriptEnabled: false });
    test("the content and the image are visible", async ({ page }) => {
      await seed({ image: true, highlights: 3 });
      await page.goto(fresh("/en/about"));
      await expect(slot(page, "about-hero").locator("img")).toBeVisible();
      await expect(slot(page, "about-hero")).toHaveCSS("clip-path", "none");
      await expect(slot(page, "about-header")).toHaveCSS("opacity", "1");
      await expect(slot(page, "about-highlight").first()).toHaveCSS("opacity", "1");
      await expect(slot(page, "about-body")).toHaveCSS("opacity", "1");
    });
  });
});

test.describe("not available yet", () => {
  test("a never-saved About answers 404 with noindex and a way home, and the nav link stays", async ({ page, request }) => {
    await seed({ published: false });
    const response = await request.get(fresh("/en/about"));
    expect(response.status()).toBe(404);
    const html = await response.text();
    expect(html).toMatch(/<meta[^>]+name="robots"[^>]+content="noindex"/);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto(fresh("/en/about"));
    const unavailable = slot(page, "about-unavailable");
    await expect(unavailable).toContainText("About is not available yet");
    await expect(unavailable.getByRole("link", { name: "Back to home" })).toHaveAttribute("href", "/en");
    await expect(page.locator("h1")).toHaveCount(0);
    await expect(slot(page, "site-header").locator('a[href="/en/about"]').first()).toBeVisible();
  });

  test("Persian never-saved view is in Persian", async ({ page }) => {
    await seed({ published: false });
    await open(page, "/about");
    await expect(slot(page, "about-unavailable")).toContainText("هنوز در دسترس نیست");
  });

  test("a published About is 200 and indexable", async ({ request }) => {
    const response = await request.get(fresh("/en/about"));
    expect(response.status()).toBe(200);
    // A page-level robots tag would be the exact value "noindex"; the dev build's site-wide tag is a different one.
    expect(await response.text()).not.toMatch(/<meta[^>]+name="robots"[^>]+content="noindex"/);
  });
});

test.describe("failure", () => {
  test("a failed read during client navigation shows an error block with Retry, and the shell stays", async ({ page }) => {
    await open(page, "/en");
    await page.route("**/api/v1/public/about", (route) => route.abort("failed"));
    await page.setViewportSize({ width: 1280, height: 900 });
    await slot(page, "site-header").locator('a[href="/en/about"]').first().click();
    const error = slot(page, "about-error");
    await expect(error).toBeVisible();
    await expect(slot(page, "about-unavailable")).toHaveCount(0);
    await expect(slot(page, "site-header")).toBeVisible();
    await page.unroute("**/api/v1/public/about");
    await error.getByRole("button", { name: "Try again" }).click();
    await expect(page.locator("h1")).toHaveText("About");
  });
});

test.describe("head and SEO", () => {
  test("title, description cut at a word boundary, og tags, canonical, hreflang, no structured data", async ({ request }) => {
    await seed({ image: true, excerptEn: LONG_EXCERPT_EN });
    const html = await (await request.get(fresh("/en/about"))).text();
    expect(html).toMatch(/<title>About \| [^<]+<\/title>/);
    const description = html.match(/<meta[^>]+name="description"[^>]+content="([^"]*)"/)![1]!;
    expect(description.length).toBeLessThanOrEqual(160);
    expect(LONG_EXCERPT_EN.startsWith(description)).toBe(true);
    expect(LONG_EXCERPT_EN[description.length]).toBe(" ");
    expect(html).toMatch(/<meta[^>]+property="og:title"[^>]+content="About \| /);
    expect(html).toContain(`property="og:description" content="${description}"`);
    expect(html).toMatch(new RegExp(`<meta[^>]+property="og:image"[^>]+content="https?://[^"]+/${HERO_KEY}"`));
    expect(html).toMatch(/<link[^>]+rel="canonical"[^>]+href="[^"?]*\/en\/about"/);
    expect(html).toMatch(/<link[^>]+rel="alternate"[^>]+hreflang="fa-IR"[^>]+href="[^"]*\/about"/);
    expect(html).toMatch(/<link[^>]+rel="alternate"[^>]+hreflang="en"[^>]+href="[^"]*\/en\/about"/);
    // No page-specific markup: the only structured data is the site module's own graph (WebSite and the inferred WebPage).
    const graphs = [...html.matchAll(/<script[^>]*ld\+json[^>]*>([\s\S]*?)<\/script>/g)].map((match) => JSON.parse(match[1]!) as { "@graph": { "@type": string | string[] }[] });
    const types = graphs.flatMap((graph) => graph["@graph"].flatMap((node) => node["@type"]));
    expect(types.filter((type) => !["WebSite", "WebPage", "AboutPage"].includes(type))).toEqual([]);
  });

  test("no og:image without a hero; Persian title and canonical", async ({ request }) => {
    const html = await (await request.get(fresh("/about"))).text();
    expect(html).not.toContain('property="og:image"');
    expect(html).toMatch(/<title>درباره ما \| [^<]+<\/title>/);
    expect(html).toMatch(/<link[^>]+rel="canonical"[^>]+href="[^"?]*\/about"/);
  });

  test("the HTML is the same for every visitor and the shared cache applies", async ({ request }) => {
    const response = await request.get("/en/about");
    expect(response.headers()["set-cookie"]).toBeUndefined();
    const api = await request.get("/api/v1/public/about");
    expect(api.headers()["cache-control"]).toContain("s-maxage=60");
  });
});

test.describe("quality", () => {
  for (const { path, dir, lang } of PATHS) {
    test(`hydrates cleanly with no console errors or warnings (${lang}/${dir})`, async ({ page }) => {
      await seed({ image: true, highlights: 3 });
      const problems: string[] = [];
      page.on("console", (message) => ["error", "warning"].includes(message.type()) && problems.push(message.text()));
      page.on("pageerror", (error) => problems.push(error.message));
      await open(page, path);
      await page.waitForTimeout(500);
      expect(problems.filter((line) => /hydrat|mismatch/i.test(line))).toEqual([]);
      expect(problems).toEqual([]);
    });

    for (const scheme of ["light", "dark"] as const) {
      test(`has no axe violations (${lang}, ${scheme})`, async ({ page }) => {
        await seed({ image: true, highlights: 3 });
        await page.emulateMedia({ colorScheme: scheme, reducedMotion: "reduce" });
        await open(page, path);
        if (scheme === "dark") await page.evaluate(() => document.documentElement.classList.add("dark"));
        const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
        expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
      });
    }

    for (const [viewport, label] of [[{ width: 1280, height: 900 }, "desktop"], [{ width: 390, height: 844 }, "mobile"]] as const) {
      test(`has no horizontal scroll and no layout shift (${lang}, ${label})`, async ({ page }) => {
        await seed({ image: true, highlights: 3 });
        await page.setViewportSize(viewport);
        await page.addInitScript(() => {
          (window as unknown as { __cls: number }).__cls = 0;
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries() as unknown as { hadRecentInput: boolean; value: number }[]) if (!entry.hadRecentInput) (window as unknown as { __cls: number }).__cls += entry.value;
          }).observe({ type: "layout-shift", buffered: true });
        });
        await open(page, path);
        await page.waitForTimeout(1500);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        expect(await page.evaluate(() => (window as unknown as { __cls: number }).__cls)).toBeLessThanOrEqual(0.05);
      });
    }
  }

  test("dark mode keeps the arch border and text on tokens", async ({ page }) => {
    await seed({ image: true, highlights: 1 });
    await page.emulateMedia({ colorScheme: "dark" });
    await open(page, "/en/about");
    await page.evaluate(() => document.documentElement.classList.add("dark"));
    await expect(slot(page, "about-hero")).toHaveCSS("border-top-width", "1px");
    const [bg, ink] = await page.evaluate(() => [getComputedStyle(document.body).backgroundColor, getComputedStyle(document.querySelector("h1")!).color]);
    expect(bg).not.toBe(ink);
  });
});
