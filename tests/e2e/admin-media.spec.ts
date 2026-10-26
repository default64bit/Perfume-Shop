import type { Page } from "@playwright/test";
import { createAdminAccount, type AdminAccount } from "./support/admin-session";
import { expect, test } from "./support/test";

// The upload route's security and validation through the real server (admin-media spec). Only
// requests that are refused before any object is stored are sent, so no RustFS is needed.
test.describe.configure({ mode: "serial" });

let superAdmin: AdminAccount;
let ordersOnly: AdminAccount;
let brandsOnly: AdminAccount;
test.beforeAll(async () => {
  brandsOnly = await createAdminAccount("+989125550195", { permissions: ["manage-brands"] });
  superAdmin = await createAdminAccount("+989125550192");
  ordersOnly = await createAdminAccount("+989125550193", { permissions: ["view-orders"] });
});
test.afterAll(async () => {
  await superAdmin?.cleanup();
  await ordersOnly?.cleanup();
  await brandsOnly?.cleanup();
});

/** A same-origin browser request, so Sec-Fetch-Site and the cookies are the real ones. */
async function upload(page: Page, purpose: string, body: string | number, type = "image/jpeg") {
  return page.evaluate(
    async ({ purpose, body, type }) => {
      // A number means "this many filler bytes", built in the page so a huge body is never serialized.
      const bytes = typeof body === "number" ? new Uint8Array(body).fill(7) : new TextEncoder().encode(body);
      const response = await fetch(`/api/v1/admin/media?purpose=${purpose}`, { method: "POST", headers: { "content-type": type }, body: bytes });
      return { status: response.status, body: await response.json().catch(() => null) };
    },
    { purpose, body, type },
  );
}
const text = (value: string) => value;

test("a guest gets 401 and an admin without manage-brands gets 403", async ({ page }) => {
  await page.goto("/en");
  expect((await upload(page, "brand", text("x"))).status).toBe(401);
  await ordersOnly.signIn(page);
  expect((await upload(page, "brand", text("x"))).status).toBe(403);
});

test("each purpose needs the permission of its own record", async ({ page }) => {
  await brandsOnly.signIn(page);
  expect((await upload(page, "scent-note", text("x"))).status).toBe(403);
  expect((await upload(page, "product", text("x"))).status).toBe(403);
  // Allowed for brands: the request gets past the permission check and is refused only as not an image.
  const brand = await upload(page, "brand", text("not an image"));
  expect([brand.status, brand.body?.data?.code]).toEqual([415, "unsupported_type"]);
});

test("an admin's invalid uploads are refused with the documented codes", async ({ page }) => {
  await superAdmin.signIn(page);
  const disguised = await upload(page, "brand", text("MZ not an image at all"), "image/jpeg");
  expect([disguised.status, disguised.body?.data?.code]).toEqual([415, "unsupported_type"]);
  const gif = await upload(page, "brand", text("GIF89a......"), "image/gif");
  expect([gif.status, gif.body?.data?.code]).toEqual([415, "unsupported_type"]);
  const empty = await upload(page, "brand", 0);
  expect(empty.status).toBe(415);
  const huge = await upload(page, "brand", 10 * 1024 * 1024 + 1);
  expect([huge.status, huge.body?.data?.code]).toEqual([413, "too_large"]);
  const badPurpose = await upload(page, "nope", text("x"));
  expect([badPurpose.status, badPurpose.body?.data?.code]).toEqual([400, "validation_failed"]);
});

test("a cross-site upload is refused by the CSRF guard, and other routes still reject non-JSON bodies", async ({ page, request }) => {
  await superAdmin.signIn(page);
  const cross = await request.post("/api/v1/admin/media?purpose=brand", { headers: { origin: "https://evil.example", "content-type": "image/jpeg" }, data: Buffer.from("x") });
  expect(cross.status()).toBe(403);
  const other = await page.evaluate(async () => {
    const response = await fetch("/api/v1/admin/brands", { method: "POST", headers: { "content-type": "image/jpeg" }, body: new Uint8Array([1, 2, 3]) });
    return response.status;
  });
  expect(other).toBe(415);
});
