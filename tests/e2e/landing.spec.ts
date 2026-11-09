import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { expect, test } from "./support/test";
import dotenv from "dotenv";
import pg from "pg";
import { MEDIA_ORIGIN, seedLandingData, type LandingSeed } from "./support/landing-seed";

// Needs a server started with NUXT_SMS_PROVIDER=mock, APP_ENV=local and
// NUXT_PUBLIC_MEDIA_BASE_URL=http://media.e2e.test, pointed at the database in
// LANDING_E2E_DATABASE_URL (or DATABASE_URL). The spec seeds and removes only its own rows. Run it
// against a throwaway database: it also creates and removes one test user.
dotenv.config({ quiet: true });
const DATABASE_URL = process.env.LANDING_E2E_DATABASE_URL ?? process.env.DATABASE_URL;
const PHONE = "+989125550777";
const PHONE_INPUT = "۰۹۱۲۵۵۵۰۷۷۷";
const TAG = "e2e-landing-offers";
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800"><rect width="600" height="800" fill="#d8c9b8"/></svg>';

test.skip(!DATABASE_URL, "LANDING_E2E_DATABASE_URL or DATABASE_URL is required to seed the landing data");
// Tests in this file run in order in one worker (not fully parallel), so they share one seed and a
// failure does not skip the rest.
test.describe.configure({ mode: "default" });

let seed: LandingSeed;
const db = () => new pg.Client({ connectionString: DATABASE_URL });

async function removeUser() {
  const client = db();
  await client.connect();
  try {
    await client.query("DELETE FROM favorites WHERE user_id IN (SELECT id FROM users WHERE phone_e164 = $1)", [PHONE]);
    await client.query("DELETE FROM auth_sessions WHERE user_id IN (SELECT id FROM users WHERE phone_e164 = $1)", [PHONE]);
    for (const table of ["otp_send_events", "otp_challenges"]) await client.query(`DELETE FROM ${table} WHERE phone_e164 = $1`, [PHONE]);
    await client.query("DELETE FROM users WHERE phone_e164 = $1", [PHONE]);
  } finally {
    await client.end();
  }
}

test.beforeAll(async () => {
  await removeUser();
  seed = await seedLandingData(DATABASE_URL!);
});
test.afterAll(async () => {
  await seed?.cleanup();
  await removeUser();
});
test.beforeEach(async ({ context }) => {
  await context.route(`${MEDIA_ORIGIN}/**`, (route) => route.fulfill({ contentType: "image/svg+xml", body: SVG }));
  await context.route("**/_media/**", (route) => route.fulfill({ contentType: "image/svg+xml", body: SVG }));
});

const LOCALES = [
  { path: "/", dir: "rtl", lang: "fa" },
  { path: "/en", dir: "ltr", lang: "en" },
] as const;
const DESKTOP = { width: 1280, height: 900 };
const MOBILE = { width: 390, height: 844 };

/**
 * Opens a landing path with a unique query so the server renders it fresh: the page is shared-cached
 * (swr 60 s, keyed by the full URL), and the seed changes between runs.
 */
const fresh = (path: string) => `${path}${path.includes("?") ? "&" : "?"}cb=${Date.now()}${Math.floor(Math.random() * 1e6)}`;
const open = (page: Page, path: string) => page.goto(fresh(path));

const LAZY_SECTIONS = ['input[role="combobox"]', "#landing-popular-title", "#landing-why-us-title", "#landing-notes-title", "#faq h2"];

/**
 * Scrolls every lazily hydrated section into view and waits until each has hydrated (they hydrate
 * when visible), then returns to the top. Interacting earlier would race the hydration.
 */
async function hydrateEverything(page: Page) {
  // A dev server may reload once while it optimizes dependencies; wait for a settled document.
  await page.waitForLoadState("load");
  await page.waitForFunction(() => document.body !== null && document.readyState === "complete");
  const hydrated = (selector: string) =>
    page.evaluate((sel) => {
      // `v-hydrated` marks each section once it is mounted on the client (a production build leaves no other trace).
      return document.querySelector(sel)?.closest("[data-section-hydrated]") != null;
    }, selector);
  await expect
    .poll(
      async () => {
        const pending: string[] = [];
        for (const selector of LAZY_SECTIONS) {
          if (await hydrated(selector)) continue;
          pending.push(selector);
          await page.locator(selector).first().scrollIntoViewIfNeeded().catch(() => undefined);
        }
        return pending;
      },
      { message: "sections still waiting to hydrate", timeout: 30_000, intervals: [400] },
    )
    .toEqual([]);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(200);
}

async function signInThroughDialog(page: Page) {
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.locator("input[type=tel]").fill(PHONE_INPUT);
  await dialog.locator("input[type=tel]").press("Enter");
  await expect(dialog.locator('[data-slot="otp-box"]')).toHaveCount(5);
  await dialog.getByRole("button", { name: /Continue|ادامه/ }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
}

const popularCards = () =>
  seed.perfumes.slice(0, 3).map((p) => ({
    id: p.id,
    slug: p.slug,
    name: { fa: p.nameFa, en: p.nameEn },
    image: { url: `${MEDIA_ORIGIN}/e2e-landing/${p.slug.replace("e2e-landing-", "p")}.webp`, alt: { fa: p.nameFa, en: p.nameEn }, width: 600, height: 800 },
    fromPriceToman: 160_000,
    unavailable: false,
  }));

for (const { path, dir, lang } of LOCALES) {
  test.describe(`landing ${path}`, () => {
    test("renders the six sections in the fixed order with the right document direction", async ({ page }) => {
      await page.setViewportSize(DESKTOP);
      await open(page, path);
      await expect(page.locator("html")).toHaveAttribute("dir", dir);
      await expect(page.locator("html")).toHaveAttribute("lang", lang === "fa" ? /fa/ : /en/);
      await hydrateEverything(page);
      const tops: Record<string, number> = {};
      for (const [name, selector] of [
        ["hero", "#landing-hero-title"],
        ["search", 'form[role="search"]'],
        ["popular", "#landing-popular-title"],
        ["whyUs", "#landing-why-us-title"],
        ["notes", "#landing-notes-title"],
        ["faq", "#faq"],
        ["footer", "footer"],
      ] as const) {
        const box = await page.locator(selector).first().boundingBox();
        expect(box, name).not.toBeNull();
        tops[name] = box!.y + (await page.evaluate(() => window.scrollY));
      }
      const order = Object.entries(tops).sort((a, b) => a[1] - b[1]).map(([name]) => name);
      expect(order).toEqual(["hero", "search", "popular", "whyUs", "notes", "faq", "footer"]);
      await expect(page.locator("h1")).toHaveCount(1);
    });

    test("shows Offers between the hero and search when a Promotion is live, and each item opens the shop on it", async ({ page }) => {
      const [promotion] = await seed.query(
        `INSERT INTO promotions (title_fa, title_en, percentage, starts_at, ends_at, enabled, show_in_marquee, show_as_banner, target_kind)
         VALUES ($1, $2, 25, now() - interval '1 hour', now() + interval '1 hour', true, true, true, 'all') RETURNING id`,
        [`${TAG}-فا`, `${TAG} Offer`],
      );
      try {
        await page.setViewportSize(DESKTOP);
        await open(page, path);
        await hydrateEverything(page);
        const offers = page.locator('[data-slot="landing-offers"]');
        await expect(offers).toBeVisible();
        const [hero, offersBox, search] = await Promise.all([page.locator("#landing-hero-title").boundingBox(), offers.boundingBox(), page.locator('form[role="search"]').boundingBox()]);
        expect(hero!.y).toBeLessThan(offersBox!.y);
        expect(offersBox!.y).toBeLessThan(search!.y);
        const link = offers.locator('[data-slot="offers-banner"]').first();
        await expect(link).toHaveAttribute("href", new RegExp(`promotion=${promotion!.id}`));
        await expect(offers.locator('[data-slot="offers-ticker-playpause"]')).toBeVisible();
      } finally {
        await seed.query("DELETE FROM promotions WHERE id = $1", [promotion!.id]);
      }
    });

    test("serves the hero, Why us, Notes and FAQ in the first HTML, before any script runs", async ({ request }) => {
      const html = await (await request.get(fresh(path))).text();
      expect((html.match(/data-slot="hero-slide"/g) ?? []).length).toBe(10);
      expect(html).toContain('fetchpriority="high"');
      for (const marker of ["landing-why-us-title", "landing-notes-title", 'id="faq"']) expect(html).toContain(marker);
      expect(html).toContain("&lt;b&gt;checkout&lt;/b&gt;".replace("checkout", lang === "en" ? "checkout" : "پرداخت"));
    });

    for (const [scheme, viewport, label] of [
      ["light", DESKTOP, "desktop"],
      ["dark", DESKTOP, "desktop"],
      ["light", MOBILE, "mobile"],
      ["dark", MOBILE, "mobile"],
    ] as const) {
      test(`has no axe violations (${scheme}, ${label}) @a11y`, async ({ page }) => {
        await page.emulateMedia({ colorScheme: scheme });
        await page.setViewportSize(viewport);
        await open(page, path);
        await hydrateEverything(page);
        const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
        expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
      });
    }

    for (const [viewport, label] of [[DESKTOP, "desktop"], [MOBILE, "mobile"]] as const) {
      test(`keeps layout shift within the page budget (${label})`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await page.addInitScript(() => {
          (window as unknown as { __cls: number }).__cls = 0;
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries() as unknown as { hadRecentInput: boolean; value: number }[]) {
              if (!entry.hadRecentInput) (window as unknown as { __cls: number }).__cls += entry.value;
            }
          }).observe({ type: "layout-shift", buffered: true });
        });
        await open(page, path);
        await hydrateEverything(page);
        const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
        test.info().annotations.push({ type: "cls", description: cls.toFixed(3) });
        expect(cls).toBeLessThanOrEqual(0.1);
      });
    }
  });
}

test.describe("hero carousel", () => {
  const track = (page: Page) => page.locator('[data-slot="carousel-content"] > div').first();
  // Embla settles to sub-pixel positions, so compare the horizontal offset with a small tolerance.
  const offset = (page: Page) =>
    track(page).evaluate((el) => {
      const matrix = new DOMMatrixReadOnly(getComputedStyle(el).transform);
      return matrix.m41;
    });
  const same = (a: number, b: number) => expect(Math.abs(a - b)).toBeLessThan(3);

  test("autoplays every four seconds and a visible control pauses and resumes it", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await open(page, "/en");
    await expect(page.locator('[data-slot="hero-playpause"]')).toBeVisible();
    const start = await offset(page);
    await page.waitForTimeout(4600);
    const moved = await offset(page);
    expect(Math.abs(moved - start)).toBeGreaterThan(20);
    await page.locator('[data-slot="hero-playpause"]').click();
    await expect(page.locator('[data-slot="hero-playpause"]')).toHaveAttribute("aria-pressed", "true");
    await page.mouse.move(5, 5); // leave the carousel so only the user's pause is in effect
    await page.waitForTimeout(600);
    const paused = await offset(page);
    await page.waitForTimeout(4600);
    same(await offset(page), paused);
    await expect(page.locator('[role="group"][aria-roledescription="slide"]').first()).toBeVisible();
  });

  test("pauses while hovered", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await open(page, "/en");
    await expect(page.locator('[data-slot="hero-playpause"]')).toBeVisible();
    await page.locator('[aria-roledescription="carousel"]').hover();
    await page.waitForTimeout(600);
    const held = await offset(page);
    await page.waitForTimeout(4600);
    same(await offset(page), held);
  });

  test("never autoplays under reduced motion and offers no Pause/Play control", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setViewportSize(DESKTOP);
    await open(page, "/en");
    await expect(page.locator('[data-slot="hero-next"]')).toBeVisible();
    await expect(page.locator('[data-slot="hero-playpause"]')).toHaveCount(0);
    const start = await offset(page);
    await page.waitForTimeout(4600);
    same(await offset(page), start);
  });

  test("arrow keys follow the reading direction: ArrowLeft is next in Persian, ArrowRight in English", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    for (const [path, nextKey, prevKey] of [["/", "ArrowLeft", "ArrowRight"], ["/en", "ArrowRight", "ArrowLeft"]] as const) {
      await open(page, path);
      await page.locator('[data-slot="hero-playpause"]').click(); // stop autoplay so only keys move it
      await page.locator('[aria-roledescription="carousel"]').focus();
      await page.mouse.move(5, 5);
      const start = await offset(page);
      await page.keyboard.press(nextKey);
      await page.waitForTimeout(700);
      const after = await offset(page);
      expect(Math.abs(after - start)).toBeGreaterThan(20);
      await page.keyboard.press(prevKey);
      await page.waitForTimeout(700);
      same(await offset(page), start);
    }
  });

  test("slides link to their perfume page with a From price, and the CTA opens the Popular sort", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await open(page, "/en");
    const slide = page.locator('a[data-slot="hero-slide"]').first();
    await expect(slide).toHaveAttribute("href", /^\/en\/perfume\/e2e-landing-/);
    await expect(slide).toContainText("From");
    await expect(page.locator('a[data-slot="hero-cta"]')).toHaveAttribute("href", "/en/shop?sort=popular");
    // The unavailable perfume is among the newest ten and is labelled instead of showing a price.
    await expect(page.locator('a[data-slot="hero-slide"]', { hasText: "Unavailable" })).toHaveCount(1);
  });
});

test.describe("landing search", () => {
  const box = (page: Page) => page.getByRole("combobox");

  test("keyboard path: type, arrow to a result, Enter opens it; See all and Escape work", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await open(page, "/en");
    await hydrateEverything(page);
    await box(page).focus();
    await box(page).pressSequentially("lemon", { delay: 40 });
    await expect(page.getByRole("listbox")).toBeVisible();
    const options = page.getByRole("option");
    await expect(options.first()).toContainText("Lemon Leaf");
    await expect(options.last()).toContainText("See all results for “lemon”");
    // The panel is accessible while open.
    const axe = await new AxeBuilder({ page }).include('[role="listbox"]').withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axe.violations.map((v) => v.id)).toEqual([]);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("listbox")).toHaveCount(0);
    await expect(box(page)).toHaveValue("lemon");
    await page.keyboard.press("Escape");
    await expect(box(page)).toHaveValue("");
    await box(page).pressSequentially("lemon", { delay: 40 });
    await expect(options.first()).toBeVisible();
    await page.keyboard.press("ArrowDown");
    await expect(box(page)).toHaveAttribute("aria-activedescendant", /.+/);
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/en\/perfume\/e2e-landing-3$/);
  });

  test("Enter with nothing highlighted goes to the results page with the raw text", async ({ page }) => {
    await open(page, "/en");
    await hydrateEverything(page);
    await box(page).fill("rose water");
    await box(page).press("Enter");
    await expect(page).toHaveURL(/\/en\/shop\?q=rose%20water$/);
  });

  test("matches Persian text with an Arabic Yeh spelling variant", async ({ page }) => {
    await open(page, "/");
    await hydrateEverything(page);
    await box(page).pressSequentially("ياس", { delay: 40 }); // Arabic Yeh; stored text uses Persian Yeh
    await expect(page.getByRole("option").first()).toContainText("یاس سفید");
  });

  test("shows No matches with See all when nothing matches", async ({ page }) => {
    await open(page, "/en");
    await hydrateEverything(page);
    await box(page).pressSequentially("zzzzqq", { delay: 40 });
    await expect(page.locator('[data-slot="search-empty"]')).toContainText("No matches for “zzzzqq”");
    await expect(page.getByRole("option")).toHaveCount(1);
  });

  test("a suggestion request carries no cookie-derived data and is not cacheable", async ({ page, request }) => {
    const res = await request.get("/api/v1/catalog/search-suggestions?q=lemon");
    expect(res.status()).toBe(200);
    expect(res.headers()["cache-control"]).toContain("no-store");
    expect(res.headers()["set-cookie"]).toBeUndefined();
    void page;
  });

  test("on a phone the search takes the screen: page blurred, field at the top, suggestions below, Cancel closes it", async ({ page }) => {
    await page.setViewportSize(MOBILE);
    await open(page, "/en");
    await hydrateEverything(page);
    const panel = page.locator('[data-slot="search-panel"]');
    await box(page).focus();
    await expect(panel).toHaveAttribute("data-expanded", "true");
    await expect(page.locator('[data-slot="search-backdrop"]')).toBeVisible();
    // Pinned to the top of the screen, whatever the page scroll was.
    expect((await box(page).boundingBox())!.y).toBeLessThan(40);
    await expect(page.locator('[data-slot="mobile-tab-bar"]')).toBeHidden();
    // Inputs are at least 16 px, so iOS does not zoom the page on focus.
    expect(await box(page).evaluate((node) => parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(16);
    await box(page).pressSequentially("lemon", { delay: 40 });
    const listbox = page.getByRole("listbox");
    await expect(listbox).toBeVisible();
    // The suggestions stay inside the visible area (they scroll when the keyboard leaves less room).
    const listBox = await listbox.boundingBox();
    expect(listBox!.y + listBox!.height).toBeLessThanOrEqual(MOBILE.height);
    await page.locator('[data-slot="search-close"]').click();
    await expect(panel).not.toHaveAttribute("data-expanded", "true");
    await expect(page.locator('[data-slot="search-backdrop"]')).toHaveCount(0);
    await expect(box(page)).not.toBeFocused();
    await expect(page.locator('[data-slot="mobile-tab-bar"]')).toBeVisible();
  });

  test("on desktop the search stays in place", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await open(page, "/en");
    await hydrateEverything(page);
    await box(page).focus();
    await expect(page.locator('[data-slot="search-panel"]')).not.toHaveAttribute("data-expanded", "true");
    await expect(page.locator('[data-slot="search-backdrop"]')).toHaveCount(0);
  });

  test("works as a plain form before JavaScript: GET /shop?q=", async ({ browser }) => {
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await open(page, "/en");
    await page.locator('input[name="q"]').fill("oud");
    await page.getByRole("button", { name: "Search" }).click();
    await expect(page).toHaveURL(/\/en\/shop\?q=oud$/);
    await context.close();
  });
});

test.describe("popular section", () => {
  test("shows tabs with the Women tab selected, empty until the scoring service exists, and every tab stays selectable", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await open(page, "/en");
    await hydrateEverything(page);
    const tabs = page.getByRole("tab");
    await expect(tabs).toHaveText(["Women", "Men", "Cold", "Warm"]);
    await expect(tabs.first()).toHaveAttribute("aria-selected", "true");
    await expect(page.locator('[data-slot="popular-empty"]')).toBeVisible();
    for (const name of ["Men", "Cold", "Warm"]) {
      await page.getByRole("tab", { name, exact: true }).click();
      await expect(page.getByRole("tab", { name, exact: true })).toHaveAttribute("aria-selected", "true");
    }
    await expect(page.locator('a[data-slot="popular-view-all"]')).toHaveAttribute("href", "/en/shop?sort=popular&temperature=warm");
  });

  test("renders cards with a large first card, From prices and a View all link carrying the tab filter", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await page.route("**/api/v1/catalog/popular?gender=men", (route) => route.fulfill({ json: { items: popularCards() } }));
    await open(page, "/en");
    await hydrateEverything(page);
    await page.getByRole("tab", { name: "Men", exact: true }).click();
    const cards = page.locator('[data-slot="popular-card"]');
    await expect(cards).toHaveCount(3);
    await expect(cards.first()).toHaveAttribute("data-large", "true");
    const [large, small] = [await cards.nth(0).boundingBox(), await cards.nth(1).boundingBox()];
    expect(large!.height).toBeGreaterThan(small!.height);
    await expect(cards.first()).toContainText("From 160,000 Toman");
    await expect(page.locator('a[data-slot="popular-view-all"]')).toHaveAttribute("href", "/en/shop?sort=popular&gender=men");
  });

  test("a guest's heart opens sign-in and the favorite is saved exactly once after signing in, then removed on toggle", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await page.route("**/api/v1/catalog/popular?gender=men", (route) => route.fulfill({ json: { items: popularCards() } }));
    const writes: string[] = [];
    page.on("request", (r) => r.url().includes("/api/v1/me/favorites/") && writes.push(`${r.method()} ${new URL(r.url()).pathname}`));
    await open(page, "/en");
    await hydrateEverything(page);
    await page.getByRole("tab", { name: "Men", exact: true }).click();
    const first = popularCards()[0]!;
    const heart = page.locator('[data-slot="popular-card"]').first().locator('[data-slot="favorite"]');
    await expect(heart).toHaveAttribute("aria-pressed", "false");
    await removeUser(); // the phone's OTP send limits are per phone; start each sign-in clean
    await heart.click();
    expect(writes).toEqual([]); // nothing is saved before authentication
    await signInThroughDialog(page);
    await expect(heart).toHaveAttribute("aria-pressed", "true", { timeout: 15_000 }); // the resumed PUT can wait behind other shards' load
    const rows = await seed.query("SELECT count(*)::int AS n FROM favorites WHERE perfume_id = $1", [first.id]);
    expect(rows[0]!.n).toBe(1);
    expect(writes.filter((w) => w.startsWith("PUT"))).toEqual([`PUT /api/v1/me/favorites/${first.id}`]);
    await heart.click();
    await expect(heart).toHaveAttribute("aria-pressed", "false");
    await expect.poll(async () => (await seed.query("SELECT count(*)::int AS n FROM favorites WHERE perfume_id = $1", [first.id]))[0]!.n).toBe(0);
  });
});

test.describe("notes and FAQ", () => {
  test("Notes are links to the catalog filtered by note", async ({ page }) => {
    await open(page, "/en");
    await hydrateEverything(page);
    const chips = page.locator("#landing-notes-title").locator("xpath=ancestor::section[1]").locator("li a");
    await expect(chips).toHaveCount(3);
    const hrefs = await chips.evaluateAll((els) => els.map((el) => el.getAttribute("href")));
    expect(hrefs.sort()).toEqual(seed.noteIds.map((id) => `/en/shop?note=${id}`).sort());
  });

  test("the FAQ opens its first item, keeps one open at a time and shows markup as text", async ({ page }) => {
    await open(page, "/en");
    await hydrateEverything(page);
    const triggers = page.locator("#faq").getByRole("button");
    const answers = page.locator('#faq [data-slot="faq-answer"]');
    await expect(triggers.nth(0)).toHaveAttribute("aria-expanded", "true");
    await expect(triggers.nth(1)).toHaveAttribute("aria-expanded", "false");
    await expect(answers.nth(0)).toBeVisible();
    await expect(answers.nth(1)).toBeHidden(); // in the DOM, but not displayed while closed
    await triggers.nth(1).click();
    await expect(triggers.nth(0)).toHaveAttribute("aria-expanded", "false");
    await expect(triggers.nth(1)).toHaveAttribute("aria-expanded", "true");
    await expect(answers.nth(0)).toBeHidden();
    await expect(answers.nth(1)).toBeVisible();
    await expect(answers.nth(1)).toContainText("<b>checkout</b>");
    await expect(answers.nth(1).locator("b")).toHaveCount(0);
    await triggers.nth(1).click();
    await expect(triggers.nth(1)).toHaveAttribute("aria-expanded", "false");
    await expect(answers.nth(1)).toBeHidden();
  });

  test("the header FAQ link lands on the FAQ heading below the sticky header, with focus", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await open(page, "/en");
    await page.locator('[data-slot="site-header"]').getByRole("link", { name: /FAQ/ }).click();
    await expect(page).toHaveURL(/\/en\/?#faq$/);
    const heading = page.locator("#landing-faq-title");
    await expect(heading).toBeInViewport();
    await expect(heading).toBeFocused();
    const [h, header] = [await heading.boundingBox(), await page.locator('[data-slot="site-header"]').boundingBox()];
    expect(h!.y).toBeGreaterThanOrEqual(header!.y + header!.height - 1);
  });
});

test("the cached landing HTML is identical for a guest and a signed-in visitor", async ({ page, request, browser }) => {
  await page.setViewportSize(DESKTOP);
  await open(page, "/en");
  await removeUser();
  await page.locator('[data-slot="auth-slot"] button').click();
  await signInThroughDialog(page);
  await expect(page.getByRole("button", { name: /Account menu/ })).toBeVisible();
  const cookies = await page.context().cookies();
  expect(cookies.length).toBeGreaterThan(0);
  // The first render after a server start is warming its caches and its payload differs slightly from later ones,
  // whoever asks, so warm the server up before comparing.
  await request.get(fresh("/en"));
  // Two separate renders (different cache keys), one with the session cookie and one without.
  const signedIn = await page.context().request.get(fresh("/en"));
  const guestContext = await browser.newContext();
  const guest = await guestContext.request.get(fresh("/en"));
  // Drop what legitimately differs between two renders: the cache-busting query, timestamps in the
  // dehydrated query state and, in dev only, Nuxt's inline server-log script.
  const normalize = (html: string) =>
    html
      .replace(/<script[^>]*data-nuxt-logs[^>]*>.*?<\/script>/gs, "")
      .replace(/\b1[0-9]{12}\b/g, "T") // epoch milliseconds in the dehydrated query state
      .replace(/cb=\d+/g, "cb=")
      .replace(/_payload\.json\?[^"']*/g, "_payload.json");
  expect(normalize(await signedIn.text())).toBe(normalize(await guest.text()));
  expect(signedIn.headers()["set-cookie"]).toBeUndefined();
  await guestContext.close();
});
