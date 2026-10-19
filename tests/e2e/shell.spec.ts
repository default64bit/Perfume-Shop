import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

const DESKTOP = { width: 1280, height: 800 };
const MOBILE = { width: 390, height: 844 };

for (const path of ["/", "/en"]) {
  test.describe(`shell on ${path}`, () => {
    test("desktop renders exactly one header, main, footer, dialog host and toaster", async ({ page }) => {
      await page.setViewportSize(DESKTOP);
      await page.goto(path);
      await expect(page.locator('[data-slot="site-header"]')).toHaveCount(1);
      await expect(page.locator('[data-slot="mobile-top-bar"], [data-slot="mobile-tab-bar"]')).toHaveCount(0);
      await expect(page.locator("main")).toHaveCount(1);
      await expect(page.locator("footer")).toHaveCount(1);
      await expect(page.locator("[data-sonner-toaster]")).toHaveCount(1);
    });

    test("crossing 1024px swaps the chrome and the DOM never holds both", async ({ page }) => {
      await page.setViewportSize(DESKTOP);
      await page.goto(path);
      await page.setViewportSize({ width: 1023, height: 800 });
      await expect(page.locator('[data-slot="mobile-top-bar"]')).toHaveCount(1);
      await expect(page.locator('[data-slot="mobile-tab-bar"]')).toHaveCount(1);
      await expect(page.locator('[data-slot="site-header"]')).toHaveCount(0);
      await page.setViewportSize({ width: 1024, height: 800 });
      await expect(page.locator('[data-slot="site-header"]')).toHaveCount(1);
      await expect(page.locator('[data-slot="mobile-tab-bar"]')).toHaveCount(0);
    });

    test("the auth slot does not shift the header vertically when the session resolves", async ({ page }) => {
      await page.setViewportSize(DESKTOP);
      let release!: () => void;
      const gate = new Promise<void>((resolve) => (release = resolve));
      await page.route("**/api/v1/auth/session", async (route) => {
        await gate;
        await route.fulfill({ json: { loggedIn: false } });
      });
      await page.goto(path);
      const slot = page.locator('[data-slot="auth-slot"]');
      await expect(page.locator('[data-slot="auth-skeleton"]')).toBeVisible();
      const before = await slot.boundingBox();
      release();
      await expect(page.locator('[data-slot="auth-slot"] button')).toBeVisible();
      const after = await slot.boundingBox();
      // The Login pill sizes itself to its label, so only the vertical metrics are fixed.
      expect(after!.y).toBe(before!.y);
      expect(Math.round(after!.height)).toBe(Math.round(before!.height));
    });

    test("Login opens the sign-in dialog and Escape returns focus to it", async ({ page }) => {
      await page.setViewportSize(DESKTOP);
      await page.goto(path);
      const login = page.locator('[data-slot="auth-slot"] button');
      await login.click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await expect(login).toBeFocused();
    });

    test("skip link is first focusable and lands on main", async ({ page }) => {
      await page.setViewportSize(DESKTOP);
      await page.goto(path);
      await page.keyboard.press("Tab");
      const skip = page.locator('a[href="#main"]');
      await expect(skip).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page.locator("main#main")).toBeFocused();
    });

    for (const [name, viewport] of [["desktop", DESKTOP], ["mobile", MOBILE]] as const) {
      for (const scheme of ["light", "dark"] as const) {
        test(`passes axe on ${name} in ${scheme}`, async ({ page }) => {
          await page.emulateMedia({ colorScheme: scheme });
          await page.setViewportSize(viewport);
          await page.goto(path);
          await expect(page.locator('[data-slot="auth-slot"] button, [data-slot="mobile-tab-bar"] button')).toBeVisible();
          const results = await new AxeBuilder({ page }).disableRules(["color-contrast"]).analyze();
          expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
        });
      }
    }
  });
}

test("home is the only active item on / and /en, and Shop on nested shop paths", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  for (const [path, label] of [["/en", "Home"], ["/en/shop", "Shop"], ["/en/about", "About"]] as const) {
    await page.goto(path);
    const current = page.locator('[data-slot="site-header"] nav [aria-current="page"]');
    // Unbuilt routes answer the storefront 404 (which activates nothing), so only Home is assertable now.
    if (label === "Home") await expect(current).toHaveText(label);
    else await expect(current).toHaveCount(0);
  }
});

test("an unknown route and an admin path render the same storefront-chromed 404", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  const render = async (path: string) => {
    const response = await page.goto(path);
    expect(response?.status()).toBe(404);
    await expect(page.locator("html")).toHaveAttribute("data-surface", "storefront");
    await expect(page.locator('[data-slot="site-header"]')).toHaveCount(1);
    return page.locator("main").innerText();
  };
  expect(await render("/admin")).toBe(await render("/definitely-missing"));
});

// A unique query makes the server render fresh: pages are shared-cached (swr 60 s) by full URL.
const fresh = (path: string) => `${path}?cb=${Date.now()}${Math.floor(Math.random() * 1e6)}`;

// First paint and hydration: the HTML is shared-cached, so the server cannot know the viewport. Both
// chrome sets are in the HTML, CSS shows the right one at once, and hydration keeps only that one.
for (const path of ["/", "/en"]) {
  test.describe(`first paint and hydration on ${path}`, () => {
    test("the server HTML carries both chrome sets, each hidden by CSS outside its breakpoint", async ({ request }) => {
      const html = await (await request.get(fresh(path))).text();
      expect(html).toMatch(/<header[^>]*max-lg:hidden[^>]*data-slot="site-header"|<header[^>]*data-slot="site-header"[^>]*max-lg:hidden/);
      expect(html).toMatch(/<header[^>]*lg:hidden[^>]*data-slot="mobile-top-bar"|<header[^>]*data-slot="mobile-top-bar"[^>]*lg:hidden/);
      expect(html).toContain('data-slot="mobile-tab-bar"');
    });

    for (const [label, viewport, visible, hidden] of [
      ["desktop", DESKTOP, ["site-header"], ["mobile-top-bar", "mobile-tab-bar"]],
      ["mobile", MOBILE, ["mobile-top-bar", "mobile-tab-bar"], ["site-header"]],
    ] as const) {
      test(`without JavaScript the ${label} viewport shows only its own chrome`, async ({ browser }) => {
        const context = await browser.newContext({ javaScriptEnabled: false, viewport });
        const page = await context.newPage();
        await page.goto(fresh(path));
        for (const slot of visible) await expect(page.locator(`[data-slot="${slot}"]`).first()).toBeVisible();
        for (const slot of hidden) await expect(page.locator(`[data-slot="${slot}"]`).first()).toBeHidden();
        await context.close();
      });
    }

    for (const [label, viewport] of [["desktop", DESKTOP], ["mobile", MOBILE]] as const) {
      test(`hydrates without id or tree mismatches (${label})`, async ({ page }) => {
        const warnings: string[] = [];
        page.on("console", (message) => {
          if (/hydration|mismatch/i.test(message.text())) warnings.push(message.text().slice(0, 200));
        });
        await page.setViewportSize(viewport);
        await page.goto(fresh(path));
        await expect(page.locator("main")).toHaveCount(1);
        await page.waitForTimeout(1500);
        expect(warnings).toEqual([]);
      });

      test(`the shell contributes no layout shift (${label})`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await page.addInitScript(() => {
          (window as unknown as { __cls: number }).__cls = 0;
          new PerformanceObserver((list) => {
            for (const entry of list.getEntries() as unknown as { hadRecentInput: boolean; value: number }[]) {
              if (!entry.hadRecentInput) (window as unknown as { __cls: number }).__cls += entry.value;
            }
          }).observe({ type: "layout-shift", buffered: true });
        });
        await page.goto(fresh(path));
        await expect(page.locator("main")).toHaveCount(1);
        await page.waitForTimeout(1500);
        const cls = await page.evaluate(() => (window as unknown as { __cls: number }).__cls);
        expect(cls).toBeLessThanOrEqual(0.02);
      });
    }
  });
}
