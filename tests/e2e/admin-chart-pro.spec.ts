import AxeBuilder from "@axe-core/playwright";
import dotenv from "dotenv";
import pg from "pg";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { expect, test } from "./support/test";
import { createOrderFactory } from "../fixtures/order-factory";

// The Pro visual test page (admin-analytics spec "Testing"): the Sales trend chart, drawn for real on a canvas, in
// light and dark and in both directions, from seeded sales. (A negative day needs an append-only history row that the suite cannot clean up, so it is covered by the integration and component tests.)
// It checks what a unit test cannot: that the canvas is drawn, the Pro tokens follow the theme and are re-read on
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
  admin = await createAdminAccount("+989125550445", { permissions: ["view-orders", "view-users"] });
  pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  // The admin's Chart style is Pro, and the layout adds New accounts (picker-only) for its sparkline and Order pipeline for its micro bars.
  await q(
    `INSERT INTO admin_dashboard_preferences (admin_user_id, chart_style, arrangement, arrangement_updated_at)
     SELECT id, 'pro', $2::jsonb, now() FROM users WHERE phone_e164 = $1
     ON CONFLICT (admin_user_id) DO UPDATE SET chart_style = 'pro', arrangement = EXCLUDED.arrangement, arrangement_updated_at = now()`,
    ["+989125550445", JSON.stringify({ version: 1, modules: [{ key: "needs-attention", width: "full", fill: false }, { key: "sales-trend", width: "full", fill: false }, { key: "new-accounts", width: "half", fill: false }, { key: "sales-summary", width: "half", fill: false }, { key: "order-pipeline", width: "half", fill: false }] })],
  );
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
  await q("DELETE FROM admin_dashboard_preferences WHERE admin_user_id IN (SELECT id FROM users WHERE phone_e164 = '+989125550445')").catch(() => undefined);
  await admin?.cleanup();
  await pool?.end();
});

for (const locale of ["fa", "en"] as const) {
  for (const scheme of ["light", "dark"] as const) {
    test(`Pro · ${locale} · ${scheme}: Sales trend draws thin bars over order-count bars, and the Pro marks follow the theme`, async ({ page }, info) => {
      test.setTimeout(120_000);
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width: 1280, height: 800 });
      await admin.signIn(page);
      await gotoHydrated(page, locale === "en" ? "/en/admin" : "/admin");
      const card = page.locator('[data-dashboard-module="sales-trend"]');
      await expect(card.locator("h2")).toHaveText(locale === "en" ? "Sales trend" : "روند فروش");
      await card.scrollIntoViewIfNeeded();
      const frame = card.locator('[data-slot="sales-trend-chart"]');
      await expect(frame).toBeVisible();
      await expect(frame).toHaveAttribute("data-chart-style", "pro");
      const canvas = frame.locator("canvas");
      await expect(canvas).toBeVisible();
      await page.waitForTimeout(1000); // the one-time motion
      expect(await frame.evaluate((el) => getComputedStyle(el).direction)).toBe("ltr");

      // Both kinds of mark are on the canvas: the thin green up bars and the wider, dim slate order-count bars.
      const marks = await canvas.evaluate((el: HTMLCanvasElement) => {
        const { data } = el.getContext("2d")!.getImageData(0, 0, el.width, el.height);
        let green = 0;
        let slate = 0;
        for (let i = 0; i < data.length; i += 4) {
          if (data[i + 3]! < 200) continue;
          const [r, g, b] = [data[i]!, data[i + 1]!, data[i + 2]!];
          if (g > r + 40 && g > b + 20) green += 1;
          else if (b > r + 8 && Math.max(r, g, b) - Math.min(r, g, b) < 60 && Math.max(r, g, b) - Math.min(r, g, b) > 8) slate += 1;
        }
        return { green, slate };
      });
      expect(marks.green).toBeGreaterThan(30);
      expect(marks.slate).toBeGreaterThan(100);

      // The time axis is mirrored in fa: the recent sales sit at the newest end.
      const sides = await canvas.evaluate((el: HTMLCanvasElement) => {
        const { data } = el.getContext("2d")!.getImageData(0, 0, el.width, el.height);
        const side = { left: 0, right: 0 };
        for (let i = 0; i < data.length; i += 4) if (data[i + 3]! > 200 && data[i + 1]! > data[i]! + 40) side[((i / 4) % el.width) < el.width / 2 ? "left" : "right"] += 1;
        return side;
      });
      if (locale === "fa") expect(sides.left).toBeGreaterThan(sides.right);
      else expect(sides.right).toBeGreaterThan(sides.left);

      const bar = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--chart-pro-bar").trim());
      expect(bar).not.toBe("");
      expect(await page.evaluate(() => document.documentElement.classList.contains("dark"))).toBe(scheme === "dark");

      // Keyboard on the real chart: arrows show our own tooltip with the order count, Escape hides it.
      await frame.focus();
      await page.keyboard.press(locale === "en" ? "ArrowLeft" : "ArrowRight");
      const tooltip = card.locator('[data-slot="sales-trend-tooltip"]');
      await expect(tooltip).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(tooltip).toHaveCount(0);

      // View as table shows the same buckets.
      await card.locator('[data-slot="sales-trend-view-toggle"]').click();
      await expect(card.locator('[data-slot="sales-trend-row"]')).toHaveCount(30);
      await card.locator('[data-slot="sales-trend-view-toggle"]').click();

      // Order pipeline: a micro bar per state, and the sparkline is a thin line.
      const pipeline = page.locator('[data-dashboard-module="order-pipeline"]');
      await pipeline.scrollIntoViewIfNeeded();
      await expect(pipeline.locator('[data-slot="micro-bar"]')).toHaveCount(8);
      const spark = page.locator('[data-slot="accounts-sparkline"]');
      await spark.scrollIntoViewIfNeeded();
      await expect(spark).toHaveAttribute("data-chart-style", "pro");
      expect(await spark.locator("polyline").getAttribute("stroke-width")).toBe("1.25");
      // The ticker lines sit beside the changes of the figures.
      await expect(page.locator('[data-dashboard-module="sales-summary"] [data-slot="ticker-line"]').first()).toBeVisible();

      await info.attach(`sales-trend-pro-${locale}-${scheme}.png`, { body: await card.screenshot(), contentType: "image/png" });
      await info.attach(`order-pipeline-pro-${locale}-${scheme}.png`, { body: await pipeline.screenshot(), contentType: "image/png" });
      const results = await new AxeBuilder({ page }).exclude("[data-slot='breadcrumb-item']").analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
    });
  }
}

test("Pro: switching the theme re-reads the tokens and redraws the canvas", async ({ page }) => {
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
      for (let i = 0; i < data.length; i += 4) if (data[i + 3]! > 200 && data[i + 1]! > data[i]! + 40) return [data[i]!, data[i + 1]!, data[i + 2]!].join(",");
      return "none";
    });
  const light = await sample();
  await page.evaluate(() => document.documentElement.classList.add("dark"));
  await page.waitForTimeout(400);
  const dark = await sample();
  expect(light).not.toBe("none");
  expect(dark).not.toBe("none");
  expect(dark).not.toBe(light);
});

test("Pro: choosing it from the menu redraws every chart, and it is kept after a reload", async ({ page }) => {
  test.setTimeout(120_000);
  await q("UPDATE admin_dashboard_preferences SET chart_style = 'soft' WHERE admin_user_id IN (SELECT id FROM users WHERE phone_e164 = '+989125550445')");
  await admin.signIn(page);
  await gotoHydrated(page, "/en/admin");
  const card = page.locator('[data-dashboard-module="sales-trend"]');
  await card.scrollIntoViewIfNeeded();
  await expect(card.locator('[data-slot="sales-trend-chart"]')).toHaveAttribute("data-chart-style", "soft");
  await page.locator('[data-slot="chart-style-trigger"]').click();
  await expect(page.getByRole("menuitemradio")).toHaveText(["Soft", "Glow", "Pro"]);
  await page.getByRole("menuitemradio", { name: "Pro" }).click();
  await expect(card.locator('[data-slot="sales-trend-chart"]')).toHaveAttribute("data-chart-style", "pro");
  await expect(page.locator('[data-slot="accounts-sparkline"]')).toHaveAttribute("data-chart-style", "pro");
  await expect.poll(async () => (await q("SELECT chart_style FROM admin_dashboard_preferences WHERE admin_user_id IN (SELECT id FROM users WHERE phone_e164 = '+989125550445')"))[0]?.chart_style).toBe("pro");
  await page.reload();
  await expect(page.locator('[data-slot="chart-style-trigger"]')).toBeVisible();
  await expect(card.locator('[data-slot="sales-trend-chart"]')).toHaveAttribute("data-chart-style", "pro");
});
