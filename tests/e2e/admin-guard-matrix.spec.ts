import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import dotenv from "dotenv";
import pg from "pg";
import { findAdminOperation } from "../../shared/constants/admin-operations";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { gotoHydrated } from "./support/page";
import { removeTestAccount, signInThroughApi } from "./support/profile-session";
import { expect, test } from "./support/test";

// The permission matrix of the admin catalog API through the real server: every endpoint is refused
// to a visitor (401) and to an admin without a qualifying permission (403), and is not refused to an
// admin holding exactly one qualifying permission. "Not refused" means the request got past the guard
// (it then fails validation or is not found: every body is deliberately invalid, so nothing is created). A file-system
// check keeps the table complete: a new handler without a row fails this spec.
dotenv.config({ quiet: true });
test.describe.configure({ mode: "serial" });

const ID = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b";
type Method = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
interface Endpoint {
  /** The handler file under server/api/v1/admin, to keep this table complete. */
  file: string;
  method: Method;
  url: string;
  /** Permissions of which any one lets the request past the guard. */
  allowed: string[];
  /** An admin's own state: any admin passes, whatever their roles grant, and a non-admin is refused. */
  anyAdmin?: boolean;
}

const BRANDS = "manage-brands";
const NOTES = "manage-scent-notes";
const OCCASIONS = "manage-occasions";
const SIZES = "manage-bottle-sizes";
const ENDPOINTS: Endpoint[] = [
  { file: "brands/index.get.ts", method: "GET", url: "/brands", allowed: [BRANDS] },
  { file: "brands/index.post.ts", method: "POST", url: "/brands", allowed: [BRANDS] },
  { file: "brands/[id].patch.ts", method: "PATCH", url: `/brands/${ID}`, allowed: [BRANDS] },
  { file: "brands/[id].delete.ts", method: "DELETE", url: `/brands/${ID}`, allowed: [BRANDS] },
  { file: "scent-notes/index.get.ts", method: "GET", url: "/scent-notes", allowed: [NOTES] },
  { file: "scent-notes/index.post.ts", method: "POST", url: "/scent-notes", allowed: [NOTES] },
  { file: "scent-notes/[id].patch.ts", method: "PATCH", url: `/scent-notes/${ID}`, allowed: [NOTES] },
  { file: "scent-notes/[id].delete.ts", method: "DELETE", url: `/scent-notes/${ID}`, allowed: [NOTES] },
  { file: "occasions/index.get.ts", method: "GET", url: "/occasions", allowed: [OCCASIONS] },
  { file: "occasions/index.post.ts", method: "POST", url: "/occasions", allowed: [OCCASIONS] },
  { file: "occasions/[id].patch.ts", method: "PATCH", url: `/occasions/${ID}`, allowed: [OCCASIONS] },
  { file: "occasions/[id].delete.ts", method: "DELETE", url: `/occasions/${ID}`, allowed: [OCCASIONS] },
  { file: "bottle-sizes/index.get.ts", method: "GET", url: "/bottle-sizes", allowed: [SIZES] },
  { file: "bottle-sizes/index.post.ts", method: "POST", url: "/bottle-sizes", allowed: [SIZES] },
  { file: "bottle-sizes/[id].delete.ts", method: "DELETE", url: `/bottle-sizes/${ID}`, allowed: [SIZES] },
  // The two price endpoints need both keys, so no single permission qualifies (see the both-keys test below).
  { file: "bottle-sizes/[id]/prices.get.ts", method: "GET", url: `/bottle-sizes/${ID}/prices`, allowed: [] },
  { file: "bottle-sizes/[id]/prices.put.ts", method: "PUT", url: `/bottle-sizes/${ID}/prices`, allowed: [] },
  { file: "bottle-sizes/[id]/enable.post.ts", method: "POST", url: `/bottle-sizes/${ID}/enable`, allowed: [SIZES] },
  { file: "bottle-sizes/[id]/disable.post.ts", method: "POST", url: `/bottle-sizes/${ID}/disable`, allowed: [SIZES] },
  { file: "options/brands.get.ts", method: "GET", url: "/options/brands", allowed: ["view-products", "create-products", "edit-products", BRANDS] },
  { file: "options/scent-notes.get.ts", method: "GET", url: "/options/scent-notes", allowed: ["view-products", "create-products", "edit-products", NOTES] },
  { file: "options/occasions.get.ts", method: "GET", url: "/options/occasions", allowed: ["view-products", "create-products", "edit-products", OCCASIONS] },
  { file: "options/bottle-sizes.get.ts", method: "GET", url: "/options/bottle-sizes", allowed: ["view-products", "create-products", "edit-products", "manage-product-prices", "manage-bottle-sizes"] },
  { file: "options/roles.get.ts", method: "GET", url: "/options/roles", allowed: ["view-users", "view-roles"] },
  { file: "prerequisites.get.ts", method: "GET", url: "/prerequisites?record=products", allowed: ["view-products"] },
  { file: "products/index.get.ts", method: "GET", url: "/products", allowed: ["view-products"] },
  { file: "products/index.post.ts", method: "POST", url: "/products", allowed: ["create-products"] },
  { file: "products/[id].get.ts", method: "GET", url: `/products/${ID}`, allowed: ["view-products"] },
  { file: "products/[id].put.ts", method: "PUT", url: `/products/${ID}`, allowed: ["edit-products", "manage-product-prices", "manage-product-images"] },
  { file: "products/[id]/publish.post.ts", method: "POST", url: `/products/${ID}/publish`, allowed: ["publish-products"] },
  { file: "products/[id]/archive.post.ts", method: "POST", url: `/products/${ID}/archive`, allowed: ["archive-products"] },
  { file: "products/[id]/restore.post.ts", method: "POST", url: `/products/${ID}/restore`, allowed: ["archive-products"] },
  { file: "products/[id]/availability.post.ts", method: "POST", url: `/products/${ID}/availability`, allowed: ["manage-product-availability"] },
  { file: "nav-counts.get.ts", method: "GET", url: "/nav-counts", allowed: [], anyAdmin: true },
  { file: "notifications/index.get.ts", method: "GET", url: "/notifications", allowed: [], anyAdmin: true },
  { file: "notifications/[id]/read.post.ts", method: "POST", url: `/notifications/${ID}/read`, allowed: [], anyAdmin: true },
  { file: "notifications/[id]/read.delete.ts", method: "DELETE", url: `/notifications/${ID}/read`, allowed: [], anyAdmin: true },
  { file: "notifications/read-all.post.ts", method: "POST", url: "/notifications/read-all", allowed: [], anyAdmin: true },
  { file: "orders/index.get.ts", method: "GET", url: "/orders", allowed: ["view-orders"] },
  { file: "orders/[id].get.ts", method: "GET", url: `/orders/${ID}`, allowed: ["view-orders"] },
  { file: "orders/[id]/transitions.post.ts", method: "POST", url: `/orders/${ID}/transitions`, allowed: ["manage-order-fulfillment"] },
  { file: "orders/[id]/refund.post.ts", method: "POST", url: `/orders/${ID}/refund`, allowed: ["issue-refunds"] },
  { file: "orders/[id]/refund/complete.post.ts", method: "POST", url: `/orders/${ID}/refund/complete`, allowed: ["issue-refunds"] },
  { file: "orders/[id]/refund/switch-to-wallet.post.ts", method: "POST", url: `/orders/${ID}/refund/switch-to-wallet`, allowed: ["issue-refunds"] },
  { file: "orders/[id]/refund/destination/reveal.post.ts", method: "POST", url: `/orders/${ID}/refund/destination/reveal`, allowed: ["view-refund-destinations"] },
  { file: "reconciliation-cases/index.get.ts", method: "GET", url: "/reconciliation-cases", allowed: ["view-payment-reconciliation"] },
  { file: "reconciliation-cases/[id].get.ts", method: "GET", url: `/reconciliation-cases/${ID}`, allowed: ["view-payment-reconciliation"] },
  { file: "reconciliation-cases/[id]/resolve.post.ts", method: "POST", url: `/reconciliation-cases/${ID}/resolve`, allowed: ["resolve-payment-reconciliation"] },
  { file: "reconciliation-cases/[id]/request-return-details.post.ts", method: "POST", url: `/reconciliation-cases/${ID}/request-return-details`, allowed: ["resolve-payment-reconciliation"] },
  { file: "reconciliation-cases/[id]/destination/reveal.post.ts", method: "POST", url: `/reconciliation-cases/${ID}/destination/reveal`, allowed: ["view-refund-destinations"] },
  { file: "reconciliation-cases/bulk-no-funds.post.ts", method: "POST", url: "/reconciliation-cases/bulk-no-funds", allowed: ["resolve-payment-reconciliation"] },
  { file: "orders/[id]/tracking.put.ts", method: "PUT", url: `/orders/${ID}/tracking`, allowed: ["manage-order-fulfillment"] },
  { file: "orders/[id]/delivery-corrections.post.ts", method: "POST", url: `/orders/${ID}/delivery-corrections`, allowed: ["manage-order-fulfillment"] },
  { file: "shop-content/about.get.ts", method: "GET", url: "/shop-content/about", allowed: ["manage-shop-content"] },
  { file: "shop-content/about.put.ts", method: "PUT", url: "/shop-content/about", allowed: ["manage-shop-content"] },
  { file: "shop-content/contact.get.ts", method: "GET", url: "/shop-content/contact", allowed: ["manage-shop-content"] },
  { file: "shop-content/contact.put.ts", method: "PUT", url: "/shop-content/contact", allowed: ["manage-shop-content"] },
  { file: "shop-content/faqs/index.get.ts", method: "GET", url: "/shop-content/faqs", allowed: ["manage-shop-content"] },
  { file: "shop-content/faqs/index.post.ts", method: "POST", url: "/shop-content/faqs", allowed: ["manage-shop-content"] },
  { file: "shop-content/faqs/order.put.ts", method: "PUT", url: "/shop-content/faqs/order", allowed: ["manage-shop-content"] },
  { file: "shop-content/faqs/[id].put.ts", method: "PUT", url: `/shop-content/faqs/${ID}`, allowed: ["manage-shop-content"] },
  { file: "shop-content/faqs/[id].delete.ts", method: "DELETE", url: `/shop-content/faqs/${ID}`, allowed: ["manage-shop-content"] },
  { file: "shop-content/messages/index.get.ts", method: "GET", url: "/shop-content/messages", allowed: ["manage-shop-content"] },
  { file: "shop-content/messages/[id].get.ts", method: "GET", url: `/shop-content/messages/${ID}`, allowed: ["manage-shop-content"] },
  { file: "shop-content/messages/[id]/handle.post.ts", method: "POST", url: `/shop-content/messages/${ID}/handle`, allowed: ["manage-shop-content"] },
  { file: "blog/categories/index.get.ts", method: "GET", url: "/blog/categories", allowed: ["manage-blog"] },
  { file: "blog/categories/index.post.ts", method: "POST", url: "/blog/categories", allowed: ["manage-blog"] },
  { file: "blog/categories/[id].patch.ts", method: "PATCH", url: `/blog/categories/${ID}`, allowed: ["manage-blog"] },
  { file: "blog/categories/[id].delete.ts", method: "DELETE", url: `/blog/categories/${ID}`, allowed: ["manage-blog"] },
  { file: "blog/articles/index.get.ts", method: "GET", url: "/blog/articles", allowed: ["manage-blog"] },
  { file: "blog/articles/index.post.ts", method: "POST", url: "/blog/articles", allowed: ["manage-blog"] },
  { file: "blog/articles/[id].get.ts", method: "GET", url: `/blog/articles/${ID}`, allowed: ["manage-blog"] },
  { file: "blog/articles/[id].patch.ts", method: "PATCH", url: `/blog/articles/${ID}`, allowed: ["manage-blog"] },
  { file: "blog/articles/[id].delete.ts", method: "DELETE", url: `/blog/articles/${ID}`, allowed: ["manage-blog"] },
  { file: "blog/articles/[id]/publish.post.ts", method: "POST", url: `/blog/articles/${ID}/publish`, allowed: ["manage-blog"] },
  { file: "blog/articles/[id]/unpublish.post.ts", method: "POST", url: `/blog/articles/${ID}/unpublish`, allowed: ["manage-blog"] },
  { file: "blog/perfumes.get.ts", method: "GET", url: "/blog/perfumes", allowed: ["manage-blog"] },
  { file: "shop-settings/index.get.ts", method: "GET", url: "/shop-settings", allowed: ["view-shop-settings"] },
  { file: "shop-settings/status.get.ts", method: "GET", url: "/shop-settings/status", allowed: ["view-orders", "view-shop-settings"] },
  { file: "shop-settings/delivery.put.ts", method: "PUT", url: "/shop-settings/delivery", allowed: ["manage-delivery-settings"] },
  { file: "shop-settings/tracking.put.ts", method: "PUT", url: "/shop-settings/tracking", allowed: ["manage-delivery-settings"] },
  { file: "shop-settings/gift-wrap.put.ts", method: "PUT", url: "/shop-settings/gift-wrap", allowed: ["manage-gift-wrap-settings"] },
  { file: "audit-log/index.get.ts", method: "GET", url: "/audit-log", allowed: ["view-audit-log"] },
  { file: "audit-log/actors.get.ts", method: "GET", url: "/audit-log/actors", allowed: ["view-audit-log"] },
  { file: "audit-log/[id].get.ts", method: "GET", url: `/audit-log/${ID}`, allowed: ["view-audit-log"] },
  { file: "cancellation-requests/index.get.ts", method: "GET", url: "/cancellation-requests", allowed: ["review-cancellation-requests"] },
  { file: "cancellation-requests/[id]/approve.post.ts", method: "POST", url: `/cancellation-requests/${ID}/approve`, allowed: ["review-cancellation-requests"] },
  { file: "cancellation-requests/[id]/reject.post.ts", method: "POST", url: `/cancellation-requests/${ID}/reject`, allowed: ["review-cancellation-requests"] },
  { file: "wallets/index.get.ts", method: "GET", url: "/wallets", allowed: ["view-wallets"] },
  { file: "wallets/[userId].get.ts", method: "GET", url: `/wallets/${ID}`, allowed: ["view-wallets"] },
  // These need two keys, so no single permission qualifies (see the both-keys test below).
  { file: "wallets/[userId]/transactions.get.ts", method: "GET", url: `/wallets/${ID}/transactions`, allowed: [] },
  { file: "wallets/[userId]/adjustments.post.ts", method: "POST", url: `/wallets/${ID}/adjustments`, allowed: [] },
  { file: "discounts/index.get.ts", method: "GET", url: "/discounts", allowed: ["manage-discounts"] },
  { file: "discounts/index.post.ts", method: "POST", url: "/discounts", allowed: ["manage-discounts"] },
  { file: "discounts/[id].put.ts", method: "PUT", url: `/discounts/${ID}`, allowed: ["manage-discounts"] },
  { file: "discounts/[id].delete.ts", method: "DELETE", url: `/discounts/${ID}`, allowed: ["manage-discounts"] },
  { file: "discounts/[id]/enable.post.ts", method: "POST", url: `/discounts/${ID}/enable`, allowed: ["manage-discounts"] },
  { file: "discounts/[id]/disable.post.ts", method: "POST", url: `/discounts/${ID}/disable`, allowed: ["manage-discounts"] },
  { file: "promotions/index.get.ts", method: "GET", url: "/promotions", allowed: ["manage-discounts"] },
  { file: "promotions/index.post.ts", method: "POST", url: "/promotions", allowed: ["manage-discounts"] },
  { file: "promotions/preview-matches.post.ts", method: "POST", url: "/promotions/preview-matches", allowed: ["manage-discounts"] },
  { file: "promotions/[id].get.ts", method: "GET", url: `/promotions/${ID}`, allowed: ["manage-discounts"] },
  { file: "promotions/[id].put.ts", method: "PUT", url: `/promotions/${ID}`, allowed: ["manage-discounts"] },
  { file: "promotions/[id].delete.ts", method: "DELETE", url: `/promotions/${ID}`, allowed: ["manage-discounts"] },
  { file: "promotions/[id]/enable.post.ts", method: "POST", url: `/promotions/${ID}/enable`, allowed: ["manage-discounts"] },
  { file: "promotions/[id]/disable.post.ts", method: "POST", url: `/promotions/${ID}/disable`, allowed: ["manage-discounts"] },
  { file: "roles/index.get.ts", method: "GET", url: "/roles", allowed: ["view-roles"] },
  { file: "roles/[id].get.ts", method: "GET", url: `/roles/${ID}`, allowed: ["view-roles"] },
  { file: "roles/index.post.ts", method: "POST", url: "/roles", allowed: ["manage-roles"] },
  { file: "roles/[id].put.ts", method: "PUT", url: `/roles/${ID}`, allowed: ["manage-roles"] },
  { file: "roles/[id].delete.ts", method: "DELETE", url: `/roles/${ID}`, allowed: ["manage-roles"] },
  { file: "users/index.get.ts", method: "GET", url: "/users", allowed: ["view-users"] },
  { file: "users/[id].get.ts", method: "GET", url: `/users/${ID}`, allowed: ["view-users"] },
  { file: "users/index.post.ts", method: "POST", url: "/users", allowed: ["create-users"] },
  { file: "users/[id]/roles.put.ts", method: "PUT", url: `/users/${ID}/roles`, allowed: ["manage-roles"] },
  // Demotion needs both keys, so no single permission qualifies (see the both-keys test below).
  { file: "users/[id]/demote.post.ts", method: "POST", url: `/users/${ID}/demote`, allowed: [] },
  { file: "users/[id].patch.ts", method: "PATCH", url: `/users/${ID}`, allowed: ["edit-users"] },
  { file: "users/[id]/disable.post.ts", method: "POST", url: `/users/${ID}/disable`, allowed: ["disable-users"] },
  { file: "users/[id]/enable.post.ts", method: "POST", url: `/users/${ID}/enable`, allowed: ["disable-users"] },
  { file: "reviews/index.get.ts", method: "GET", url: "/reviews", allowed: ["moderate-reviews"] },
  { file: "reviews/[id].get.ts", method: "GET", url: `/reviews/${ID}`, allowed: ["moderate-reviews"] },
  { file: "reviews/[id]/verify.post.ts", method: "POST", url: `/reviews/${ID}/verify`, allowed: ["moderate-reviews"] },
  { file: "reviews/[id]/reject.post.ts", method: "POST", url: `/reviews/${ID}/reject`, allowed: ["moderate-reviews"] },
  { file: "reviews/[id]/hide.post.ts", method: "POST", url: `/reviews/${ID}/hide`, allowed: ["moderate-reviews"] },
  { file: "account/dashboard.get.ts", method: "GET", url: "/account/dashboard", allowed: [], anyAdmin: true },
  { file: "analytics/modules/[moduleKey].get.ts", method: "GET", url: "/analytics/modules/sales-summary", allowed: ["view-orders"] },
  // A strip needs only its page's key (STRIP_PERMISSIONS); the Users strip stands for all of them.
  { file: "analytics/strips/[stripKey].get.ts", method: "GET", url: "/analytics/strips/users", allowed: ["view-users"] },
  // A report needs view-analytics and its own key, so no single permission qualifies (see admin-reports.spec.ts).
  { file: "analytics/reports/[reportKey].get.ts", method: "GET", url: "/analytics/reports/sales", allowed: [] },
  { file: "account/dashboard/arrangement.put.ts", method: "PUT", url: "/account/dashboard/arrangement", allowed: [], anyAdmin: true },
  { file: "account/dashboard/arrangement.delete.ts", method: "DELETE", url: "/account/dashboard/arrangement", allowed: [], anyAdmin: true },
  { file: "account/dashboard/chart-style.put.ts", method: "PUT", url: "/account/dashboard/chart-style", allowed: [], anyAdmin: true },
  { file: "account/dashboard/ranges/[moduleKey].put.ts", method: "PUT", url: "/account/dashboard/ranges/sales-summary", allowed: ["view-orders"] },
  { file: "account/notification-settings.get.ts", method: "GET", url: "/account/notification-settings", allowed: [], anyAdmin: true },
  { file: "account/notification-settings.put.ts", method: "PUT", url: "/account/notification-settings", allowed: [], anyAdmin: true },
  { file: "account/push-subscriptions/index.get.ts", method: "GET", url: "/account/push-subscriptions", allowed: [], anyAdmin: true },
  { file: "account/push-subscriptions/index.post.ts", method: "POST", url: "/account/push-subscriptions", allowed: [], anyAdmin: true },
  { file: "account/push-subscriptions/index.delete.ts", method: "DELETE", url: "/account/push-subscriptions", allowed: [], anyAdmin: true },
  { file: "account/push-subscriptions/[id].delete.ts", method: "DELETE", url: `/account/push-subscriptions/${ID}`, allowed: [], anyAdmin: true },
  { file: "account/push-subscriptions/[id]/test.post.ts", method: "POST", url: `/account/push-subscriptions/${ID}/test`, allowed: [], anyAdmin: true },
  { file: "media/[id]/file.get.ts", method: "GET", url: `/media/${ID}/file`, allowed: ["view-products", BRANDS, NOTES, "manage-product-images", "manage-shop-content", "manage-blog"] },
  // The upload is gated by the permission of the record it is for.
  { file: "media.post.ts", method: "POST", url: "/media?purpose=brand", allowed: [BRANDS] },
  { file: "media.post.ts", method: "POST", url: "/media?purpose=scent-note", allowed: [NOTES] },
  { file: "media.post.ts", method: "POST", url: "/media?purpose=product", allowed: ["manage-product-images"] },
  { file: "media.post.ts", method: "POST", url: "/media?purpose=about", allowed: ["manage-shop-content"] },
  { file: "media.post.ts", method: "POST", url: "/media?purpose=blog", allowed: ["manage-blog"] },
  // The import preview reads a multipart body; the guard is checked before the body is read.
  { file: "catalog-import/preview.post.ts", method: "POST", url: "/catalog-import/preview", allowed: ["import-catalog"] },
  { file: "catalog-import/template.get.ts", method: "GET", url: "/catalog-import/template", allowed: ["import-catalog"] },
  { file: "catalog-import/commit.post.ts", method: "POST", url: "/catalog-import/commit", allowed: ["import-catalog"] },
];

const walk = (dir: string): string[] => readdirSync(dir).flatMap((entry) => (statSync(join(dir, entry)).isDirectory() ? walk(join(dir, entry)).map((file) => `${entry}/${file}`) : [entry]));

// A key no endpoint qualifies on its own (the wallet transaction reads need a second key), so an admin holding only it is refused everywhere.
const UNRELATED = "view-wallet-transactions";
const HOLDERS = [...new Set(ENDPOINTS.flatMap((endpoint) => endpoint.allowed))];
// A fresh admin per run, so the 24-hour audit cap of an earlier run never hides this run's refusals.
const OUTSIDER_PHONE = `+98912555${String(7000 + Math.floor(Math.random() * 2999))}`;
const accounts = new Map<string, AdminAccount>();
let outsider: AdminAccount;

test.beforeAll(async () => {
  outsider = await createAdminAccount(OUTSIDER_PHONE, { permissions: [UNRELATED] });
  for (const [index, permission] of HOLDERS.entries()) accounts.set(permission, await createAdminAccount(`+98912555${String(3000 + index)}`, { permissions: [permission] }));
});
test.afterAll(async () => {
  await outsider?.cleanup();
  for (const account of accounts.values()) await account.cleanup();
});

test("the matrix lists every admin handler", () => {
  const listed = new Set(ENDPOINTS.map((endpoint) => endpoint.file));
  const files = walk(join(process.cwd(), "server/api/v1/admin"));
  expect(files.filter((file) => !listed.has(file))).toEqual([]);
  expect([...listed].filter((file) => !files.includes(file))).toEqual([]);
});

/** Calls every endpoint as the signed-in admin and returns the status of each, keyed by the endpoint. */
async function statuses(page: import("@playwright/test").Page) {
  return page.evaluate(async (endpoints) => {
    const result: Record<string, number> = {};
    for (const endpoint of endpoints) {
      const response = await fetch(`/api/v1/admin${endpoint.url}`, {
        method: endpoint.method,
        headers: { "content-type": "application/json" },
        body: endpoint.method === "GET" || endpoint.method === "DELETE" ? undefined : JSON.stringify({ noteIds: "not-a-list" }),
      });
      result[`${endpoint.method} ${endpoint.url}`] = response.status;
    }
    return result;
  }, ENDPOINTS.map(({ method, url }) => ({ method, url })));
}

const auditRows = async () => {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  try {
    return Number((await pool.query("SELECT count(*)::int AS n FROM admin_audit_events")).rows[0].n);
  } finally {
    await pool.end();
  }
};

test("a visitor with no session is refused everywhere (401) and leaves no audit row", async ({ page }) => {
  const before = await auditRows();
  await gotoHydrated(page, "/en");
  const result = await statuses(page);
  expect(Object.entries(result).filter(([, status]) => status !== 401)).toEqual([]);
  expect(await auditRows()).toBe(before);
});

test("a signed-in shopper who is not an admin is refused everywhere (403) and leaves no audit row", async ({ page }) => {
  const phone = "+989125550214";
  try {
    await gotoHydrated(page, "/en");
    await signInThroughApi(page, phone);
    const before = await auditRows();
    const result = await statuses(page);
    expect(Object.entries(result).filter(([, status]) => status !== 403)).toEqual([]);
    expect(await auditRows()).toBe(before);
  } finally {
    await removeTestAccount(phone);
  }
});

test("an admin without any qualifying permission is refused everywhere (403)", async ({ page }) => {
  await outsider.signIn(page);
  await gotoHydrated(page, "/en");
  const result = await statuses(page);
  // An admin's own settings carry no permission key, so even this outsider passes their guard.
  const own = new Set(ENDPOINTS.filter((endpoint) => endpoint.anyAdmin).map((endpoint) => `${endpoint.method} ${endpoint.url}`));
  expect(Object.entries(result).filter(([key, status]) => !own.has(key) && status !== 403)).toEqual([]);
  expect([...own].filter((key) => result[key] === 403)).toEqual([]);
});

const uniqueId = (index: number) => `0190a1b2-c3d4-7e5f-8a9b-${String(index + 1).padStart(12, "0")}`;

// Every mutating endpoint an admin without its permission is refused on leaves exactly one `denied` event (audit-log spec
// "Failed attempts are recorded safely"): under its registry action, the id it was called with, the reason and the required
// keys. Each endpoint is called with its own id so the 15-minute dedupe never merges two, and an admin is given at most the
// per-actor cap (20) of distinct refusals, so the endpoints are spread over as many fresh admins as that takes.
test("each refused mutation leaves exactly one denied row", async ({ page }) => {
  const mutating = ENDPOINTS.filter((endpoint) => endpoint.method !== "GET" && !endpoint.anyAdmin).map((endpoint, index) => ({ ...endpoint, url: endpoint.url.replace(ID, uniqueId(index)) }));
  const expectedKey = (endpoint: { method: string; url: string }) => {
    const matched = findAdminOperation(endpoint.method, `/api/v1/admin${endpoint.url.split("?")[0]}`)!;
    const idParam = matched.operation.idParam;
    return `${matched.operation.action}|${matched.operation.fixedId ?? (idParam ? matched.params[idParam] : "null")}`;
  };
  // Endpoints that share a key (three media uploads) are one refusal to the dedupe, so they go to the same admin and count once.
  const byKey = new Map<string, typeof mutating>();
  for (const endpoint of mutating) byKey.set(expectedKey(endpoint), [...(byKey.get(expectedKey(endpoint)) ?? []), endpoint]);
  const keys = [...byKey.keys()];
  expect(keys.length).toBeGreaterThan(40);
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const accounts: AdminAccount[] = [];
  try {
    for (let start = 0; start < keys.length; start += 20) {
      const chunk = keys.slice(start, start + 20);
      const phone = `+98912555${String(7000 + Math.floor(Math.random() * 2999))}`;
      const account = await createAdminAccount(phone, { permissions: [UNRELATED] });
      accounts.push(account);
      await account.signIn(page);
      await gotoHydrated(page, "/en");
      const statusesOf = await page.evaluate(async (endpoints) => {
        const result: number[] = [];
        for (const endpoint of endpoints) {
          const response = await fetch(`/api/v1/admin${endpoint.url}`, { method: endpoint.method, headers: { "content-type": "application/json" }, body: endpoint.method === "DELETE" ? undefined : JSON.stringify({ noteIds: "not-a-list" }) });
          result.push(response.status);
        }
        return result;
      }, chunk.flatMap((key) => byKey.get(key)!.map(({ method, url }) => ({ method, url }))));
      expect(statusesOf.every((status) => status === 403)).toBe(true);
      const rows = (
        await pool.query("SELECT action, entity_id, change_summary->>'reasonCode' AS reason, change_summary->>'method' AS method, correlation_id FROM admin_audit_events e JOIN users u ON u.id = e.actor_user_id WHERE u.phone_e164 = $1 AND e.outcome = 'denied'", [phone])
      ).rows;
      expect(rows.map((row) => `${row.action}|${row.entity_id ?? "null"}`).sort()).toEqual([...chunk].sort());
      expect(rows.every((row) => row.reason === "missing_permission" && row.correlation_id)).toBe(true);
    }
    expect(accounts.length).toBeGreaterThan(1);
  } finally {
    await pool.end();
    for (const account of accounts) await account.cleanup();
  }
});

for (const permission of HOLDERS) {
  test(`holding only ${permission}: allowed exactly where it qualifies`, async ({ page }) => {
    await accounts.get(permission)!.signIn(page);
    await gotoHydrated(page, "/en");
    const result = await statuses(page);
    const wrong = ENDPOINTS.filter((endpoint) => (result[`${endpoint.method} ${endpoint.url}`] !== 403) !== (endpoint.anyAdmin === true || endpoint.allowed.includes(permission))).map(
      (endpoint) => `${endpoint.method} ${endpoint.url} → ${result[`${endpoint.method} ${endpoint.url}`]}`,
    );
    expect(wrong).toEqual([]);
  });
}

test("the price panel endpoints need both manage-bottle-sizes and manage-product-prices", async ({ page }) => {
  const both = await createAdminAccount("+989125550216", { permissions: ["manage-bottle-sizes", "manage-product-prices"] });
  try {
    await both.signIn(page);
    await gotoHydrated(page, "/en");
    // A key-holder gets past the guard and reaches the lookup: the unknown size answers 404, never 403.
    const result = await page.evaluate(async (id) => {
      const call = async (method: string, body?: unknown) =>
        (await fetch(`/api/v1/admin/bottle-sizes/${id}/prices`, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined })).status;
      return { get: await call("GET"), put: await call("PUT", { prices: {} }) };
    }, ID);
    expect(result).toEqual({ get: 404, put: 404 });
  } finally {
    await both.cleanup();
  }
});

test("the wallet history needs view-wallet-transactions and the adjustment adjust-wallets, each with view-wallets", async ({ page }) => {
  const reads = await createAdminAccount("+989125550271", { permissions: ["view-wallets", "view-wallet-transactions"] });
  const adjusts = await createAdminAccount("+989125550272", { permissions: ["view-wallets", "adjust-wallets"] });
  const onlyTransactions = await createAdminAccount("+989125550273", { permissions: ["view-wallet-transactions"] });
  const call = (url: string, method = "GET", body?: unknown) =>
    page.evaluate(
      async ([target, verb, payload]) => (await fetch(target as string, { method: verb as string, headers: { "content-type": "application/json" }, body: payload ? JSON.stringify(payload) : undefined })).status,
      [url, method, body] as const,
    );
  try {
    // Holding both keys reaches the lookup: the unknown user answers 404, never 403. A missing key is 403.
    await reads.signIn(page);
    await gotoHydrated(page, "/en");
    expect(await call(`/api/v1/admin/wallets/${ID}/transactions`)).toBe(404);
    expect(await call(`/api/v1/admin/wallets/${ID}/adjustments`, "POST", { direction: "credit", amountToman: 1000, reason: "Goodwill", requestId: ID })).toBe(403);
    await adjusts.signIn(page);
    await gotoHydrated(page, "/en");
    expect(await call(`/api/v1/admin/wallets/${ID}/transactions`)).toBe(403);
    expect(await call(`/api/v1/admin/wallets/${ID}/adjustments`, "POST", { direction: "credit", amountToman: 1000, reason: "Goodwill", requestId: ID })).toBe(404);
    expect(await call(`/api/v1/admin/wallets/${ID}/adjustments`, "POST", { direction: "credit" })).toBe(400);
    await onlyTransactions.signIn(page);
    await gotoHydrated(page, "/en");
    expect(await call(`/api/v1/admin/wallets/${ID}/transactions`)).toBe(403); // the page key is missing
  } finally {
    for (const account of [reads, adjusts, onlyTransactions]) await account.cleanup();
  }
});

test("creating an admin needs create-users, promote-admins and manage-roles; demotion needs demote-admins and manage-roles", async ({ page }) => {
  const combos: Record<string, string[]> = {
    all: ["create-users", "promote-admins", "manage-roles", "demote-admins"],
    noCreate: ["promote-admins", "manage-roles"],
    noPromote: ["create-users", "manage-roles"],
    noRoles: ["create-users", "promote-admins", "demote-admins"],
    onlyCreate: ["create-users"],
    noDemote: ["create-users", "promote-admins", "manage-roles"],
  };
  const accounts = new Map<string, AdminAccount>();
  let index = 0;
  for (const [name, permissions] of Object.entries(combos)) accounts.set(name, await createAdminAccount(`+98912555${String(5000 + index++)}`, { permissions }));
  const call = (url: string, method: string, body: unknown) =>
    page.evaluate(async ([target, verb, payload]) => (await fetch(target as string, { method: verb as string, headers: { "content-type": "application/json" }, body: JSON.stringify(payload) })).status, [url, method, body] as const);
  // A role that does not exist: a key-holder passes every guard and is refused by validation, so nothing is ever created.
  const createAdmin = { phone: "09125559999", roleIds: [ID] };
  const statuses: Record<string, unknown> = {};
  try {
    for (const name of Object.keys(combos)) {
      await accounts.get(name)!.signIn(page);
      await gotoHydrated(page, "/en");
      statuses[name] = {
        createAdmin: await call("/api/v1/admin/users", "POST", createAdmin),
        createShopper: await call("/api/v1/admin/users", "POST", { phone: "abc" }),
        demote: await call(`/api/v1/admin/users/${ID}/demote`, "POST", { reason: "Left the team" }),
        roles: await call(`/api/v1/admin/users/${ID}/roles`, "PUT", { roleIds: [ID] }),
      };
    }
    // 400: past the guards (unknown role or invalid phone); 404: past the guards to an unknown account; 403: a missing key.
    expect(statuses).toEqual({
      all: { createAdmin: 400, createShopper: 400, demote: 404, roles: 404 },
      noCreate: { createAdmin: 403, createShopper: 403, demote: 403, roles: 404 },
      noPromote: { createAdmin: 403, createShopper: 400, demote: 403, roles: 404 },
      noRoles: { createAdmin: 403, createShopper: 400, demote: 403, roles: 403 },
      onlyCreate: { createAdmin: 403, createShopper: 400, demote: 403, roles: 403 },
      noDemote: { createAdmin: 400, createShopper: 400, demote: 403, roles: 404 },
    });
  } finally {
    for (const account of accounts.values()) await account.cleanup();
  }
});
