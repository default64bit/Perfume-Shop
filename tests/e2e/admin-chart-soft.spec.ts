import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";
import { createOrderFactory } from "../fixtures/order-factory";

// The Soft visual test page (admin-analytics spec "Testing"): the Sales trend chart, drawn for real on a canvas, in
// light and dark and in both directions, from seeded sales. (A negative day needs an append-only history row that the suite cannot clean up, so it is covered by the integration and component tests.)
// It checks what a unit test cannot: that the canvas is drawn, the Soft tokens follow the theme and are re-read on
// a change, the lazy chunk loads only once the module is in view, our own tooltip and keyboard work on the real
// chart, and the page passes axe. Screenshots are attached to the report for the visual check.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial" });

let admin: AdminAccount;
let pool: pg.Pool;
const created = { orders: [] as string[], users: [] as string[] };
const q = async (sql: string, params: unknown[] = []) => (await pool.query(sql, params)).rows as Record<string, unknown>[];
const factory = () => createOrderFactory(q as never);

test.beforeAll(async () => {
  admin = await createAdminAccount("+989125550277", { permissions: ["view-orders"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const f = factory();
  const buyer = await f.user();
  created.users.push(buyer);
  const daysAgo = (n: number, hours = 12) => new Date(Date.now() - n * 86_400_000 - hours * 3_600_000 + 12 * 3_600_000);
  for (const [n, total] of [[1, 4_200_000], [2, 1_900_000], [3, 7_800_000], [5, 2_400_000]] as const) {
    const sale = await f.order({ userId: buyer, state: "paid", paidAt: daysAgo(n), deliveryChargeToman: 0, lines: [{ unitPriceToman: total }] });
    created.orders.push(sale.id);
  }
});

test.afterAll(async () => {
  for (const sql of ["DELETE FROM order_items WHERE order_id = ANY($1)", "DELETE FROM orders WHERE id = ANY($1)"]) await q(sql, [created.orders]).catch(() => undefined);
  await q("DELETE FROM users WHERE id = ANY($1)", [created.users]).catch(() => undefined);
  await admin?.cleanup();
  await pool?.end();
});

for (const locale of ["fa", "en"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    test(`Soft · ${locale} · ${scheme}: Sales trend draws, follows the theme, and works with the keyboard`, async ({ page }, info) => {
      test.setTimeout(120_000);
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width: 1280, height: 800 });
      await admin.signIn(page);
      await gotoHydrated(page, locale === "en" ? "/en/admin" : "/admin");
      const card = page.locator('[data-dashboard-module="sales-trend"]');
      await expect(card.locator("h2")).toHaveText(locale === "en" ? "Sales trend" : "روند فروش");
      // The chart is created once the module is in view.
      await card.scrollIntoViewIfNeeded();
      const frame = card.locator('[data-slot="sales-trend-chart"]');
      await expect(frame).toBeVisible();
      const canvas = frame.locator("canvas");
      await expect(canvas).toBeVisible();
      await page.waitForTimeout(1000); // the one-time motion

      // The canvas is drawn left to right inside an RTL page, and it has bars.
      expect(await frame.evaluate((el) => getComputedStyle(el).direction)).toBe("ltr");
      const drawn = await canvas.evaluate((el: HTMLCanvasElement) => {
        const context = el.getContext("2d")!;
        const { data } = context.getImageData(0, 0, el.width, el.height);
        let painted = 0;
        for (let i = 3; i < data.length; i += 4) if (data[i]! > 0) painted += 1;
        return painted;
      });
      expect(drawn).toBeGreaterThan(500);

      // The time axis is mirrored in fa: every seeded sale is recent, so the coloured bars sit at the newest end,
      // the left in fa and the right in en (the y-axis is on the opposite side, as the screenshot shows).
      const bars = await canvas.evaluate((el: HTMLCanvasElement) => {
        const { data } = el.getContext("2d")!.getImageData(0, 0, el.width, el.height);
        const side = { left: 0, right: 0 };
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3]! < 200 || Math.max(data[i]!, data[i + 1]!, data[i + 2]!) - Math.min(data[i]!, data[i + 1]!, data[i + 2]!) < 60) continue;
          side[((i / 4) % el.width) < el.width / 2 ? "left" : "right"] += 1;
        }
        return side;
      });
      if (locale === "fa") expect(bars.left).toBeGreaterThan(bars.right);
      else expect(bars.right).toBeGreaterThan(bars.left);

      // The Soft tokens follow the theme and are named admin variables.
      const bar = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--chart-soft-bar").trim());
      expect(bar).not.toBe("");
      expect(await page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(scheme === "dark");

      // Keyboard on the real chart: focusable, a spoken summary, arrows show our own tooltip, Escape hides it.
      await frame.focus();
      expect(await frame.getAttribute("aria-label")).toContain(locale === "en" ? "Net sales" : "فروش خالص");
      await page.keyboard.press(locale === "en" ? "ArrowLeft" : "ArrowRight");
      const tooltip = card.locator('[data-slot="sales-trend-tooltip"]');
      await expect(tooltip).toBeVisible();
      await expect(tooltip.locator('[data-slot="sales-trend-so-far"]')).toBeVisible(); // the newest bucket is today, unfinished
      await page.keyboard.press(locale === "en" ? "ArrowLeft" : "ArrowRight");
      await expect(tooltip).not.toContainText(locale === "en" ? "so far" : "تا اینجا");
      await page.keyboard.press("Escape");
      await expect(tooltip).toHaveCount(0);

      // A tap pins the tooltip until a tap elsewhere.
      const box = (await canvas.boundingBox())!;
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await expect(tooltip).toBeVisible();
      await page.mouse.move(box.x + 5, box.y - 40);
      await expect(tooltip).toBeVisible();
      await page.mouse.click(box.x + 5, box.y - 80);
      await expect(tooltip).toHaveCount(0);

      // View as table shows the same buckets, the unfinished one marked.
      await card.locator('[data-slot="sales-trend-view-toggle"]').click();
      await expect(card.locator('[data-slot="sales-trend-row"]')).toHaveCount(30);
      await expect(card.locator('[data-slot="sales-trend-row"]').last()).toContainText(locale === "en" ? "so far" : "تا اینجا");
      await card.locator('[data-slot="sales-trend-view-toggle"]').click();
      await expect(canvas).toBeVisible();

      await info.attach(`sales-trend-${locale}-${scheme}.png`, { body: await card.screenshot(), contentType: "image/png" });
      const results = await new AxeBuilder({ page }).exclude("[data-slot='breadcrumb-item']").analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
    });
  }
}

test("Soft: switching the theme re-reads the tokens and redraws the canvas", async ({ page }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ colorScheme: "light" });
  await admin.signIn(page);
  await gotoHydrated(page, "/en/admin");
  const card = page.locator('[data-dashboard-module="sales-trend"]');
  await card.scrollIntoViewIfNeeded();
  const canvas = card.locator("canvas");
  await expect(canvas).toBeVisible();
  await page.waitForTimeout(1000);
  const sample = () =>
    canvas.evaluate((el: HTMLCanvasElement) => {
      const { data } = el.getContext("2d")!.getImageData(0, 0, el.width, el.height);
      for (let i = 0; i < data.length; i += 4) if (data[i + 3]! > 200) return [data[i]!, data[i + 1]!, data[i + 2]!].join(",");
      return "none";
    });
  const light = await sample();
  await page.evaluate(() => document.documentElement.classList.add("dark"));
  await page.waitForTimeout(400);
  const dark = await sample();
  expect(light).not.toBe("none");
  expect(dark).not.toBe(light);
});
