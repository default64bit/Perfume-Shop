import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import type { Page } from "@playwright/test";
import { expect, test } from "./support/test";
import { fresh, gotoHydrated, waitForHydration } from "./support/page";
import { removeTestAccount, signInThroughApi } from "./support/profile-session";

// The public Contact page (contact-page spec) through the real server, mock SMS adapter and database. The spec
// seeds the shop's contact details itself and restores them; sends are mocked except the one that must reach the
// database. Needs DATABASE_URL.
dotenv.config({ quiet: true });
test.skip(!process.env.DATABASE_URL, "DATABASE_URL is required to seed the contact details");
test.describe.configure({ mode: "default" });

const PHONE = "+989125550931";
const PATHS = [
  { path: "/contact", dir: "rtl", lang: "fa" },
  { path: "/en/contact", dir: "ltr", lang: "en" },
] as const;

let pool: pg.Pool;
let original: { contact: Record<string, unknown> | undefined; links: Record<string, unknown>[] };

type Links = { messaging?: [string, string][]; social?: [string, string][] };
async function seed(contact: Record<string, string | null>, links: Links = {}) {
  await pool.query("DELETE FROM shop_contact_links");
  const c = { support_phone: null, support_email: null, business_hours_fa: null, business_hours_en: null, physical_address_fa: null, physical_address_en: null, maps_url: null, ...contact };
  await pool.query(
    "UPDATE shop_contact SET support_phone = $1, support_email = $2, business_hours_fa = $3, business_hours_en = $4, physical_address_fa = $5, physical_address_en = $6, maps_url = $7, updated_at = now() WHERE id = 1",
    [c.support_phone, c.support_email, c.business_hours_fa, c.business_hours_en, c.physical_address_fa, c.physical_address_en, c.maps_url],
  );
  for (const group of ["messaging", "social"] as const) {
    for (const [position, [platform, url]] of (links[group] ?? []).entries()) {
      await pool.query('INSERT INTO shop_contact_links ("group", platform, url, position) VALUES ($1, $2, $3, $4)', [group, platform, url, position]);
    }
  }
}
const ALL = {
  support_phone: "021-1234 5678",
  support_email: "hello@shop.test",
  business_hours_fa: "شنبه تا چهارشنبه\n۹ تا ۱۷",
  business_hours_en: "Sat to Wed\n9 to 5",
  physical_address_fa: "تهران، خیابان آزمون",
  physical_address_en: "Tehran, Test Street",
  maps_url: "https://maps.test/place",
};
const ALL_LINKS: Links = { messaging: [["Telegram", "https://t.me/shop"], ["WhatsApp", "https://wa.me/1"]], social: [["Instagram", "https://instagram.com/shop"], ["X", "https://x.com/shop"]] };

test.beforeAll(async () => {
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  original = {
    contact: (await pool.query("SELECT * FROM shop_contact WHERE id = 1")).rows[0],
    links: (await pool.query('SELECT "group", platform, url, position FROM shop_contact_links ORDER BY "group", position')).rows,
  };
  await removeTestAccount(PHONE);
});
test.afterAll(async () => {
  if (original?.contact) {
    const c = original.contact;
    await pool.query("DELETE FROM shop_contact_links");
    await pool.query(
      "UPDATE shop_contact SET support_phone = $1, support_email = $2, business_hours_fa = $3, business_hours_en = $4, physical_address_fa = $5, physical_address_en = $6, maps_url = $7, updated_at = $8 WHERE id = 1",
      [c.support_phone, c.support_email, c.business_hours_fa, c.business_hours_en, c.physical_address_fa, c.physical_address_en, c.maps_url, c.updated_at],
    );
    for (const link of original.links) await pool.query('INSERT INTO shop_contact_links ("group", platform, url, position) VALUES ($1, $2, $3, $4)', [link.group, link.platform, link.url, link.position]);
  }
  await pool?.query("DELETE FROM notifications WHERE type = 'contact.message_waiting'").catch(() => undefined);
  await pool?.query("DELETE FROM contact_messages").catch(() => undefined);
  await pool?.end();
  await removeTestAccount(PHONE);
});
test.beforeEach(() => seed({}));

const details = (page: Page) => page.locator('[data-slot="contact-details"]');
const open = (page: Page, path: string) => gotoHydrated(page, path, { fresh: true });
const field = (page: Page, name: string) => page.locator(`#contact-${name}`);
const fillValid = async (page: Page) => {
  await field(page, "givenName").fill("Mina");
  await field(page, "familyName").fill("Rad");
  await field(page, "phone").fill("09125550931");
  await field(page, "message").fill("Hello, I have a question about my order.");
};
/** Replaces the send endpoint's answer (the token endpoint stays real). */
const mockSend = (page: Page, status: number, body: object, delayMs = 0) =>
  page.route("**/api/v1/public/contact", async (route) => {
    if (route.request().method() !== "POST") return route.fallback();
    if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
    return route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  });

test.describe("data combinations", () => {
  test("everything configured: the stack in order, active language only, safe links", async ({ page }) => {
    await seed(ALL, ALL_LINKS);
    await open(page, "/en/contact");
    const text = await details(page).innerText();
    expect(text.indexOf("hello@shop.test")).toBeLessThan(text.indexOf("021-1234 5678"));
    expect(text.indexOf("021-1234 5678")).toBeLessThan(text.indexOf("Tehran, Test Street"));
    expect(text.indexOf("Tehran, Test Street")).toBeLessThan(text.indexOf("Telegram"));
    expect(text.indexOf("Telegram")).toBeLessThan(text.indexOf("Instagram"));
    expect(text).toContain("Sat to Wed");
    expect(text).not.toContain("شنبه");
    await expect(page.locator('[data-slot="contact-email"] a')).toHaveAttribute("href", "mailto:hello@shop.test");
    await expect(page.locator('[data-slot="contact-phone"] a')).toHaveAttribute("href", "tel:02112345678");
    await expect(page.locator('[data-slot="contact-phone"] a')).toHaveAttribute("dir", "ltr");
    await expect(page.locator('[data-slot="contact-hours"]')).toHaveCSS("white-space", "pre-line");
    for (const link of await details(page).locator('a[target="_blank"]').all()) await expect(link).toHaveAttribute("rel", "noopener noreferrer");
    await expect(page.locator('[data-slot="contact-maps"]')).toHaveAttribute("href", "https://maps.test/place");
  });

  test("Persian shows the Persian hours and address", async ({ page }) => {
    await seed(ALL, ALL_LINKS);
    await open(page, "/contact");
    const text = await details(page).innerText();
    expect(text).toContain("تهران، خیابان آزمون");
    expect(text).not.toContain("Tehran, Test Street");
  });

  test("phone only: the phone and nothing else", async ({ page }) => {
    await seed({ support_phone: "+98 21 1234" });
    await open(page, "/en/contact");
    await expect(page.locator('[data-slot="contact-phone"] a')).toHaveAttribute("href", "tel:+98211234");
    for (const slot of ["contact-email", "contact-address", "contact-messaging", "contact-social", "contact-hours"]) await expect(page.locator(`[data-slot="${slot}"]`)).toHaveCount(0);
  });

  test("hours without a phone get their own label", async ({ page }) => {
    await seed({ business_hours_en: "Always open" });
    await open(page, "/en/contact");
    await expect(page.locator('[data-slot="contact-hours-block"]')).toContainText("Always open");
  });

  test("links only: pills and text links", async ({ page }) => {
    await seed({}, ALL_LINKS);
    await open(page, "/en/contact");
    await expect(page.locator('[data-slot="contact-messaging"] li')).toHaveCount(2);
    await expect(page.locator('[data-slot="contact-social"] li')).toHaveCount(2);
    await expect(page.locator('[data-slot="contact-email"]')).toHaveCount(0);
  });

  test("a maps link without an address in the active language shows neither", async ({ page }) => {
    await seed({ maps_url: "https://maps.test/x", physical_address_fa: "فقط فارسی" });
    await open(page, "/en/contact");
    await expect(page.locator('[data-slot="contact-address"]')).toHaveCount(0);
    await expect(page.locator('[data-slot="contact-maps"]')).toHaveCount(0);
  });

  test("nothing configured: eyebrow, title, lead and the form only", async ({ page }) => {
    await open(page, "/en/contact");
    await expect(details(page)).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Contact");
    await expect(page.locator('[data-slot="contact-form"]')).toBeVisible();
    expect(await page.locator("main, body").first().innerText()).not.toMatch(/undefined|null|placeholder/i);
  });

  test("a failed site-info read omits the details and the form still works", async ({ page }) => {
    await seed(ALL, ALL_LINKS);
    await page.route("**/api/v1/public/site-info", (route) => route.fulfill({ status: 500, contentType: "application/json", body: "{}" }));
    // The cart page is private, so site-info is read by the client only; the failure is then met on client navigation.
    await gotoHydrated(page, "/en/cart");
    await page.locator('a[data-slot="footer-contact"]').click();
    await expect(page).toHaveURL(/\/en\/contact$/);
    await expect(page.locator('[data-slot="contact-form"]')).toBeVisible();
    await expect(details(page)).toHaveCount(0);
  });
});

test.describe("the form", () => {
  test("submitting empty shows each error, focuses the first field and clears an error on edit", async ({ page }) => {
    await open(page, "/en/contact");
    await page.locator('[data-slot="contact-send"]').click();
    for (const name of ["givenName", "familyName", "phone", "message"]) await expect(field(page, name)).toHaveAttribute("aria-invalid", "true");
    await expect(field(page, "givenName")).toBeFocused();
    await field(page, "givenName").fill("M");
    await expect(field(page, "givenName")).not.toHaveAttribute("aria-invalid", "true");
    await expect(field(page, "familyName")).toHaveAttribute("aria-invalid", "true");
  });

  test("the counter is live, in locale digits, and turns destructive past 1000", async ({ page }) => {
    await open(page, "/contact");
    await field(page, "message").fill("a".repeat(12));
    await expect(page.locator('[data-slot="contact-counter"]')).toHaveText("۱۲ / ۱۰۰۰");
    await field(page, "message").fill("a".repeat(1001));
    await expect(page.locator('[data-slot="contact-counter"]')).toHaveAttribute("data-over", "true");
    await fillValid(page);
    await field(page, "message").fill("a".repeat(1001));
    await page.locator('[data-slot="contact-send"]').click();
    await expect(field(page, "message")).toHaveAttribute("aria-invalid", "true");
  });

  test("sending: busy, fields disabled, then success with focus on the title; Send another resets", async ({ page }) => {
    await open(page, "/en/contact");
    await mockSend(page, 200, { ok: true }, 600);
    await fillValid(page);
    const send = page.locator('[data-slot="contact-send"]');
    const width = (await send.boundingBox())!.width;
    await send.click();
    await expect(send).toHaveAttribute("aria-busy", "true");
    expect(Math.abs((await send.boundingBox())!.width - width)).toBeLessThan(1);
    await expect(field(page, "givenName")).toBeDisabled();
    const title = page.locator('[data-slot="contact-success"] h3');
    await expect(title).toHaveText("Message sent");
    await expect(title).toBeFocused();
    await page.locator('[data-slot="contact-again"]').click();
    await expect(field(page, "message")).toHaveValue("");
  });

  test("rate limited: a calm notice with no counts, and the text is kept", async ({ page }) => {
    await open(page, "/en/contact");
    await mockSend(page, 429, { statusCode: 429, statusMessage: "Too Many Requests", data: { code: "contact_rate_limited", retryAfter: 3600 } });
    await fillValid(page);
    await page.locator('[data-slot="contact-send"]').click();
    const notice = page.locator('[data-slot="contact-notice"]');
    await expect(notice).toHaveAttribute("data-kind", "rate_limited");
    expect(await notice.innerText()).not.toMatch(/\d/);
    await expect(field(page, "message")).toHaveValue("Hello, I have a question about my order.");
  });

  test("too fast: its notice shows and the visitor can send again", async ({ page }) => {
    await open(page, "/en/contact");
    await mockSend(page, 422, { statusCode: 422, statusMessage: "Unprocessable Entity", data: { code: "contact_too_fast" } });
    await fillValid(page);
    await page.locator('[data-slot="contact-send"]').click();
    await expect(page.locator('[data-slot="contact-notice"]')).toHaveAttribute("data-kind", "too_fast");
    await expect(page.locator('[data-slot="contact-send"]')).toBeEnabled();
  });

  test("failed: the destructive notice shows and the text is kept", async ({ page }) => {
    await open(page, "/en/contact");
    await page.route("**/api/v1/public/contact", (route) => (route.request().method() === "POST" ? route.abort("failed") : route.fallback()));
    await fillValid(page);
    await page.locator('[data-slot="contact-send"]').click();
    await expect(page.locator('[data-slot="contact-notice"]')).toHaveAttribute("data-kind", "failed");
    await expect(field(page, "familyName")).toHaveValue("Rad");
  });

  test("a real send stores one message even after a double click, and asks for a new token afterwards", async ({ page }) => {
    await pool.query("DELETE FROM contact_messages");
    const tokens: string[] = [];
    page.on("request", (request) => request.url().endsWith("/api/v1/public/contact/token") && tokens.push(request.url()));
    await open(page, "/en/contact");
    await fillValid(page);
    await page.waitForTimeout(3300); // a token must be three seconds old
    await page.locator('[data-slot="contact-send"]').dblclick();
    await expect(page.locator('[data-slot="contact-success"]')).toBeVisible();
    expect((await pool.query("SELECT given_name, phone_e164, locale, status FROM contact_messages")).rows).toEqual([{ given_name: "Mina", phone_e164: "+989125550931", locale: "en", status: "new" }]);
    expect(tokens.length).toBe(2); // after mount, and again after the send
  });

  test("the token is fetched on the client and is not in the cached HTML", async ({ request }) => {
    const html = await (await request.get(fresh("/en/contact"))).text();
    expect(html).not.toMatch(/contact\/token|issuedAt/);
  });
});

test.describe("pre-fill", () => {
  test("a signed-in shopper's names and phone fill the form, editable, and are not in the HTML", async ({ page, request }) => {
    await page.goto("/en");
    await signInThroughApi(page, PHONE);
    await pool.query("UPDATE users SET given_name = 'Sara', family_name = 'Noor' WHERE phone_e164 = $1", [PHONE]);
    const html = await (await page.request.get(fresh("/en/contact"))).text();
    expect(html).not.toContain("Sara");
    await open(page, "/en/contact");
    await expect(field(page, "givenName")).toHaveValue("Sara");
    await expect(field(page, "familyName")).toHaveValue("Noor");
    await expect(field(page, "phone")).toHaveValue("09125550931");
    await expect(page.locator('[data-slot="contact-signed-in-note"]')).toBeVisible();
    await field(page, "givenName").fill("Sarah");
    await expect(field(page, "givenName")).toHaveValue("Sarah");
    void request;
  });

  test("a guest sees empty fields and no note", async ({ page }) => {
    await open(page, "/en/contact");
    await expect(field(page, "givenName")).toHaveValue("");
    await expect(page.locator('[data-slot="contact-signed-in-note"]')).toHaveCount(0);
  });

  test("an order number pre-fills an editable line, client side only; anything else is ignored", async ({ page, request }) => {
    await open(page, "/en/contact?order=1000007");
    await expect(field(page, "message")).toHaveValue("About order 1000007: ");
    await field(page, "message").pressSequentially("Where is it?");
    await expect(field(page, "message")).toHaveValue("About order 1000007: Where is it?");
    expect(await (await request.get(fresh("/en/contact?order=1000007"))).text()).not.toContain("About order");
    await open(page, "/en/contact?order=abc");
    await expect(field(page, "message")).toHaveValue("");
    await open(page, "/contact?order=1000007");
    await expect(field(page, "message")).toHaveValue("درباره سفارش ۱۰۰۰۰۰۷: ");
  });
});

test.describe("footer", () => {
  test("the Contact item is always a link to the page, after Notes and FAQ, and opens no dialog", async ({ page }) => {
    await gotoHydrated(page, "/en");
    const links = page.locator('footer nav[aria-label="Visit"] a');
    const last = links.last();
    await expect(last).toHaveAttribute("href", "/en/contact");
    await expect(last).toHaveText("Contact");
    await last.click();
    await expect(page).toHaveURL(/\/en\/contact$/);
    await expect(page.getByRole("dialog")).toHaveCount(0);
  });
});

test.describe("head and caching", () => {
  test("title, description, og tags, canonical and the reciprocal hreflang pair; shared-cached", async ({ request }) => {
    for (const { path, lang } of PATHS) {
      const response = await request.get(fresh(path));
      const html = await response.text();
      expect(response.headers()["cache-control"] ?? "", path).not.toMatch(/private|no-store/);
      expect(html).toMatch(lang === "en" ? /<title>Contact \| Perfume Shop<\/title>/ : /<title>[^<|]+ \| [^<|]+<\/title>/);
      expect(html).toMatch(/<meta[^>]+property="og:title"/);
      expect(html).toMatch(/<meta[^>]+property="og:description"/);
      expect(html).toMatch(/<meta[^>]+name="description"/);
      expect(html).toMatch(/<link[^>]+rel="canonical"[^>]+href="[^"?]*\/(en\/)?contact"/);
      expect(html).toMatch(/hreflang="fa-IR"[^>]+href="[^"]*\/contact"|href="[^"]*\/contact"[^>]+hreflang="fa-IR"/);
      expect(html).toMatch(/hreflang="en"[^>]+href="[^"]*\/en\/contact"|href="[^"]*\/en\/contact"[^>]+hreflang="en"/);
    }
  });

  test("an order link is canonicalised to the plain page", async ({ request }) => {
    const html = await (await request.get(fresh("/en/contact?order=1000007"))).text();
    expect(html).toMatch(/<link[^>]+rel="canonical"[^>]+href="[^"?]*\/en\/contact"/);
  });
});

test.describe("quality", () => {
  for (const { path, dir, lang } of PATHS) {
    test(`hydrates cleanly with no console errors or warnings (${lang})`, async ({ page }) => {
      await seed(ALL, ALL_LINKS);
      const problems: string[] = [];
      // The About page is a separate ticket: the header's link to it has no route yet, which the router warns about.
      page.on("console", (message) => ["error", "warning"].includes(message.type()) && !/VUE_ROUTER_R0004.*\/about/.test(message.text()) && problems.push(message.text()));
      page.on("pageerror", (error) => problems.push(error.message));
      await open(page, path);
      await page.waitForTimeout(500);
      expect(problems.filter((line) => /hydrat|mismatch/i.test(line))).toEqual([]);
      expect(problems).toEqual([]);
    });

    test(`mirrors: the form sits at the inline-end (${lang}/${dir})`, async ({ page }) => {
      await seed(ALL, ALL_LINKS);
      await page.setViewportSize({ width: 1280, height: 900 });
      await open(page, path);
      const detailsBox = (await details(page).boundingBox())!;
      const formBox = (await page.locator('[data-slot="contact-form-card"]').boundingBox())!;
      if (dir === "rtl") expect(formBox.x).toBeLessThan(detailsBox.x);
      else expect(formBox.x).toBeGreaterThan(detailsBox.x);
    });

    for (const scheme of ["light", "dark"] as const) {
      test(`has no axe violations (${lang}, ${scheme})`, async ({ page }) => {
        await seed(ALL, ALL_LINKS);
        await page.emulateMedia({ colorScheme: scheme });
        await open(page, path);
        if (scheme === "dark") await page.evaluate(() => document.documentElement.classList.add("dark"));
        const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
        expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
      });
    }

    for (const [viewport, label] of [[{ width: 1280, height: 900 }, "desktop"], [{ width: 390, height: 844 }, "mobile"]] as const) {
      test(`has no horizontal scroll and no layout shift (${lang}, ${label})`, async ({ page }) => {
        await seed(ALL, ALL_LINKS);
        await page.setViewportSize(viewport);
        await page.addInitScript(() => {
          (window as unknown as { __cls: number }).__cls = 0;
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries() as unknown as { hadRecentInput: boolean; value: number }[]) if (!entry.hadRecentInput) (window as unknown as { __cls: number }).__cls += entry.value;
          }).observe({ type: "layout-shift", buffered: true });
        });
        await open(page, path);
        await page.waitForTimeout(500);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
        expect(await page.evaluate(() => (window as unknown as { __cls: number }).__cls)).toBeLessThanOrEqual(0.1);
        if (label === "mobile") {
          const detailsBox = (await details(page).boundingBox())!;
          const formBox = (await page.locator('[data-slot="contact-form-card"]').boundingBox())!;
          expect(formBox.y).toBeGreaterThan(detailsBox.y); // details first, then the form
        }
      });
    }
  }

  test("the page waits for hydration without a skeleton for the details", async ({ page }) => {
    await seed(ALL, ALL_LINKS);
    await page.goto(fresh("/en/contact"));
    await expect(details(page)).toBeVisible(); // already in the server HTML
    await waitForHydration(page);
  });
});
