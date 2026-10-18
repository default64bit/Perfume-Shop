import { expect, test } from "@playwright/test";

// A guest must not be able to tell the admin address from any unmatched route. (The signed-in admin
// rows of the matrix need a seeded admin session and live in the integration matrix.)
const VARIANTS = ["/admin", "/en/admin", "/Admin/", "/ADMIN", "/en/admin/", "/EN/ADMIN/products"];

test.describe("admin address for a guest", () => {
  for (const path of VARIANTS) {
    test(`${path} is the storefront 404, private and noindex, with no redirect`, async ({ request }) => {
      const response = await request.get(path, { maxRedirects: 0 });
      expect(response.status()).toBe(404);
      expect(response.headers()["cache-control"]).toContain("no-store");
      expect(response.headers()["x-robots-tag"]).toContain("noindex");
      const html = await response.text();
      expect(html).toContain('data-surface="storefront"');
      expect(html).not.toContain('data-surface="admin"');
    });
  }

  test("it renders the same not-found page as an unmatched route", async ({ request }) => {
    const admin = await request.get("/en/admin", { maxRedirects: 0 });
    const missing = await request.get("/en/this-page-does-not-exist", { maxRedirects: 0 });
    expect(admin.status()).toBe(missing.status());
    const title = (html: string) => /<h1[^>]*>(.*?)<\/h1>/s.exec(html)?.[1];
    expect(title(await admin.text())).toBe(title(await missing.text()));
  });
});
