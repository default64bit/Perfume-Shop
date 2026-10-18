import { expect, test, type Page } from "@playwright/test";

// Runs against the production build (`PLAYWRIGHT_BASE_URL`), the only place where Nuxt emits its
// real inline-script inventory and SRI integrity values (ADR-0025).

async function collectViolations(page: Page) {
  await page.addInitScript(() => {
    const store: string[] = [];
    (window as unknown as { __csp: string[] }).__csp = store;
    document.addEventListener("securitypolicyviolation", (event) => {
      store.push(`${event.violatedDirective} ${event.blockedURI}`);
    });
  });
  return () => page.evaluate(() => (window as unknown as { __csp: string[] }).__csp);
}

for (const path of ["/", "/en"]) {
  test(`${path}: first load and the cached replay raise no CSP violation`, async ({ page }) => {
    const violations = await collectViolations(page);
    const first = await page.goto(path);
    expect(first?.headers()["content-security-policy"]).toBeTruthy();
    await expect(page.locator('[data-slot="appearance-switch"]')).toBeVisible();
    expect(await violations()).toEqual([]);

    // Second request is served from the swr cache; hydration must still work under its policy.
    const second = await page.goto(path);
    expect(second?.headers()["content-security-policy"]).toBe(first?.headers()["content-security-policy"]);
    await page.locator('[data-slot="appearance-switch"]').click();
    await expect(page.locator("html")).toHaveClass(/dark|light/);
    expect(await violations()).toEqual([]);
  });
}

test("the pre-paint theme script is covered by a hash, and no nonce exists", async ({ page, request }) => {
  const response = await request.get("/");
  const csp = response.headers()["content-security-policy"]!;
  expect(csp).not.toMatch(/nonce-/);
  expect(csp).not.toContain("'unsafe-inline'; script");
  expect(csp).toMatch(/script-src [^;]*'sha256-/);
  expect(csp).toContain("script-src-attr 'none'");
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("class", /dark|light/);
});

test("an unexpected inline script is blocked", async ({ page }) => {
  await page.route("**/en", async (route) => {
    const response = await route.fetch();
    const body = (await response.text()).replace("</body>", "<script>window.__injected = true</script></body>");
    await route.fulfill({ response, body });
  });
  const violations = await collectViolations(page);
  await page.goto("/en");
  await expect(page.locator('[data-slot="appearance-switch"]')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { __injected?: boolean }).__injected)).toBeUndefined();
  expect((await violations()).some((entry) => entry.startsWith("script-src"))).toBe(true);
});
