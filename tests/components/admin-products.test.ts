import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import { createError, getQuery, readBody } from "h3";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import ProductsPage from "~/pages/admin/products/index.vue";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { AdminProductRow } from "~~/shared/schemas/admin-products";

const { toastSuccess, toastError } = vi.hoisted(() => ({ toastSuccess: vi.fn(), toastError: vi.fn() }));
vi.mock("vue-sonner", () => ({ toast: { success: toastSuccess, error: toastError } }));

const BRAND = "0190a1b2-0000-7000-8000-000000000001";
const PRODUCT_ID = "0190a1b2-0000-7000-8000-0000000000a1";
const product = (over: Partial<AdminProductRow> = {}): AdminProductRow => ({
  id: "0190a1b2-0000-7000-8000-0000000000a1",
  slug: "sultan-oud",
  name: { fa: "عود سلطانی", en: "Sultan Oud" },
  brand: { id: BRAND, nameEn: "Tom Ford", nameFa: "تام فورد" },
  primaryImage: { url: "https://media.test/images/a.webp", width: 600, height: 800, altFa: "بطری", altEn: "Bottle" },
  status: "published",
  availability: "available",
  gender: "both",
  updatedAt: "2026-10-19T21:00:00.000Z",
  ...over,
});

let permissions: string[] = [];
let items: AdminProductRow[] = [];
let total: number | null = null;
let listStatus = 200;
const requests: Record<string, unknown>[] = [];
registerEndpoint("/api/v1/auth/session", () => ({ loggedIn: true, user: { givenName: "Sara", familyName: null, isAdmin: true, permissions } }));
registerEndpoint("/api/v1/admin/products", {
  method: "GET",
  handler: (event) => {
    const query = getQuery(event);
    requests.push(query);
    if (listStatus !== 200) throw createError({ statusCode: listStatus, data: { code: "internal-error" } });
    return { items, total: total ?? items.length, page: Number(query.page ?? 1), pageSize: 20 };
  },
});
let stateError: { status: number; data: unknown } | null = null;
const stateCalls: { action: string; id: string; body: unknown }[] = [];
for (const action of ["archive", "restore"] as const) {
  registerEndpoint(`/api/v1/admin/products/${PRODUCT_ID}/${action}`, {
    method: "POST",
    handler: async (event) => {
      stateCalls.push({ action, id: PRODUCT_ID, body: await readBody(event) });
      if (stateError) throw createError({ statusCode: stateError.status, data: stateError.data });
      return {};
    },
  });
}
registerEndpoint("/api/v1/admin/prerequisites", () => ({ record: "products", items: [{ key: "brand", met: false }, { key: "scent-note", met: false }, { key: "occasion", met: false }, { key: "bottle-size", met: true }] }));
// The page's analytics strip has its own tests (admin-strips-pages); here it just answers, so the list's alerts are the only ones.
registerEndpoint("/api/v1/admin/analytics/strips/products", () => ({ strip: "products", figures: [{ key: "published", kind: "count", window: "now", value: 1, previous: null }] }));
registerEndpoint("/api/v1/admin/options/brands", () => ({ items: [{ id: BRAND, nameEn: "Tom Ford", nameFa: "تام فورد" }] }));

const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 60));
  await flushPromises();
};
const mounted: { unmount: () => void }[] = [];
async function mount(route = "/en/admin/products") {
  const Host = defineComponent({ render: () => h(TooltipProvider, null, { default: () => h(ProductsPage) }) });
  const wrapper = await mountSuspended(Host, { attachTo: document.body, route });
  mounted.push(wrapper);
  await settle();
  return wrapper;
}
const byText = (selector: string, text: string) => [...document.querySelectorAll<HTMLElement>(selector)].find((el) => el.textContent?.includes(text));

beforeEach(() => {
  useNuxtApp().$queryClient.clear();
  permissions = ["view-products", "create-products", "edit-products"];
  items = [];
  total = null;
  listStatus = 200;
  requests.length = 0;
  stateCalls.length = 0;
  stateError = null;
  toastSuccess.mockReset();
  toastError.mockReset();
});
afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = "";
});

const openActions = async (wrapper: Awaited<ReturnType<typeof mount>>) => {
  await wrapper.find("tbody button[aria-haspopup=menu]").trigger("keydown", { key: "Enter" });
  await settle();
};
const menuLabels = () => [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent?.trim());

describe("Products list row actions", () => {
  beforeEach(() => {
    permissions = ["view-products", "edit-products", "archive-products"];
  });

  it("offers Edit and Archive on a draft or published row, and Restore on an archived one", async () => {
    items = [product({ status: "published" })];
    await openActions(await mount());
    expect(menuLabels()).toEqual(["Edit", "Archive"]);
    mounted.pop()!.unmount();
    document.body.innerHTML = "";

    items = [product({ status: "archived" })];
    useNuxtApp().$queryClient.clear();
    await openActions(await mount());
    expect(menuLabels()).toEqual(["Edit", "Restore as draft"]);
  });

  it("shows the Actions column to an admin who can only archive, without Edit", async () => {
    permissions = ["view-products", "archive-products"];
    items = [product({ status: "draft" })];
    await openActions(await mount());
    expect(menuLabels()).toEqual(["Archive"]);
  });

  it("hides Archive and Restore without archive-products", async () => {
    permissions = ["view-products", "edit-products"];
    items = [product({ status: "published" })];
    await openActions(await mount());
    expect(menuLabels()).toEqual(["Edit"]);
  });

  it("archives after the confirmation, sending the row's version, and refreshes the list", async () => {
    items = [product({ status: "published" })];
    await openActions(await mount());
    byText('[role="menuitem"]', "Archive")!.click();
    await settle();
    expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain("“Sultan Oud” leaves the shop");
    expect(stateCalls).toHaveLength(0);
    const before = requests.length;
    byText('[role="alertdialog"] button', "Archive")!.click();
    await settle();
    expect(stateCalls).toEqual([{ action: "archive", id: PRODUCT_ID, body: { expectedUpdatedAt: "2026-10-19T21:00:00.000Z" } }]);
    expect(toastSuccess).toHaveBeenCalledWith("Product archived.");
    expect(requests.length).toBeGreaterThan(before);
  });

  it("does not archive when the confirmation is cancelled", async () => {
    items = [product({ status: "published" })];
    await openActions(await mount());
    byText('[role="menuitem"]', "Archive")!.click();
    await settle();
    byText('[role="alertdialog"] button', "Cancel")!.click();
    await settle();
    expect(stateCalls).toHaveLength(0);
  });

  it("restores an archived row at once", async () => {
    items = [product({ status: "archived" })];
    await openActions(await mount());
    byText('[role="menuitem"]', "Restore as draft")!.click();
    await settle();
    expect(stateCalls).toEqual([{ action: "restore", id: PRODUCT_ID, body: { expectedUpdatedAt: "2026-10-19T21:00:00.000Z" } }]);
    expect(toastSuccess).toHaveBeenCalledWith("Product restored as a draft.");
  });

  it("tells the admin and reloads when the row was changed elsewhere, or the action no longer applies", async () => {
    items = [product({ status: "published" })];
    stateError = { status: 409, data: { code: "stale_version", current: {} } };
    await openActions(await mount());
    byText('[role="menuitem"]', "Archive")!.click();
    await settle();
    const before = requests.length;
    byText('[role="alertdialog"] button', "Archive")!.click();
    await settle();
    expect(toastError).toHaveBeenCalledWith("This product was changed elsewhere. Reload and try again.");
    expect(requests.length).toBeGreaterThan(before);
  });

  it("shows an error toast when the action fails", async () => {
    items = [product({ status: "archived" })];
    stateError = { status: 500, data: { code: "internal-error" } };
    await openActions(await mount());
    byText('[role="menuitem"]', "Restore as draft")!.click();
    await settle();
    expect(toastError).toHaveBeenCalledWith("The change could not be made. Try again.");
  });
});

describe("Products list (en)", () => {
  it("shows image, name, brand, status, availability, gender and the updated date, with Previous/Next text", async () => {
    items = [product()];
    const wrapper = await mount();
    const row = wrapper.find("tbody tr");
    expect(row.find("img").attributes("src")).toBe("https://media.test/images/a.webp");
    expect(row.find("img").attributes("alt")).toBe("Bottle");
    expect(row.text()).toContain("Sultan Oud");
    expect(row.text()).toContain("Tom Ford");
    expect(row.text()).toContain("Published");
    expect(row.text()).toContain("Available");
    expect(row.text()).toContain("Both");
    expect(row.text()).toContain("20 Oct 2026");
    expect(wrapper.text()).toContain("Showing 1–1 of 1");
  });

  it("highlights an unavailable perfume, dims an archived row, and shows a placeholder when there is no image", async () => {
    items = [product({ availability: "unavailable", primaryImage: null }), product({ id: "b", status: "archived", name: { fa: "ب", en: "Archived One" } })];
    const wrapper = await mount();
    const rows = wrapper.findAll("tbody tr");
    expect(rows[0]!.text()).toContain("Unavailable");
    expect(rows[0]!.find('[role="img"]').attributes("aria-label")).toBe("No image");
    expect(rows[1]!.classes()).toContain("opacity-60");
    expect(rows[0]!.classes()).not.toContain("opacity-60");
  });

  it("falls back to the other language's name with a note, then to 'Untitled draft'", async () => {
    items = [
      product({ id: "a", name: { fa: "فقط فارسی", en: null } }),
      product({ id: "b", name: { fa: null, en: null }, slug: null, status: "draft", brand: null, gender: null }),
    ];
    const wrapper = await mount();
    const [first, second] = wrapper.findAll("tbody tr");
    expect(first!.text()).toContain("فقط فارسی");
    expect(first!.text()).toContain("(no English name)");
    expect(second!.text()).toContain("Untitled draft");
    expect(second!.text()).toContain("—"); // gender or brand placeholder
  });

  it("links the name to the edit page only with edit-products", async () => {
    items = [product()];
    const withEdit = await mount();
    expect(withEdit.find("tbody a").attributes("href")).toBe("/en/admin/products/0190a1b2-0000-7000-8000-0000000000a1");
    expect(withEdit.find("tbody button[aria-label^='Actions for']").exists()).toBe(true);
    mounted.pop()!.unmount();
    document.body.innerHTML = "";

    permissions = ["view-products"];
    useNuxtApp().$queryClient.clear();
    const viewOnly = await mount();
    expect(viewOnly.find("tbody a").exists()).toBe(false);
    expect(viewOnly.text()).toContain("Sultan Oud");
    expect(viewOnly.findAll("thead th").map((th) => th.text())).not.toContain("Actions");
  });

  it("shows the New product button only with create-products", async () => {
    items = [product()];
    const allowed = await mount();
    expect(allowed.findAll("a").find((a) => a.text().includes("New product"))?.attributes("href")).toBe("/en/admin/products/new");
    mounted.pop()!.unmount();
    document.body.innerHTML = "";

    permissions = ["view-products", "edit-products"];
    useNuxtApp().$queryClient.clear();
    const denied = await mount();
    expect(denied.findAll("a").some((a) => a.text().includes("New product"))).toBe(false);
  });

  it("sends the URL state to the API: search, every filter and the page", async () => {
    items = [product()];
    await mount(`/en/admin/products?q=oud&status=draft&availability=unavailable&brand=none&gender=both&temperature=cold&page=2`);
    expect(requests[0]).toEqual({ q: "oud", status: "draft", availability: "unavailable", brand: "none", gender: "both", temperature: "cold", page: "2" });
  });

  it("drops invalid URL values instead of sending them", async () => {
    await mount(`/en/admin/products?status=gone&gender=kids&page=0&brand=acme&q=ok`);
    expect(requests[0]).toEqual({ q: "ok" });
  });

  it("debounces typing in the search box into a q request and resets the page", async () => {
    items = [product()];
    const wrapper = await mount("/en/admin/products?page=1");
    const input = wrapper.find('input[type="search"]');
    await input.setValue("sultan");
    await new Promise((resolve) => setTimeout(resolve, 450));
    await settle();
    expect(requests.at(-1)).toMatchObject({ q: "sultan" });
    expect(requests.at(-1)).not.toHaveProperty("page");
  });

  it("says 'No products match' with Clear filters when filters leave nothing, keeping the toolbar", async () => {
    const wrapper = await mount("/en/admin/products?status=draft");
    expect(wrapper.text()).toContain("No products match");
    expect(wrapper.find('input[type="search"]').exists()).toBe(true);
    expect(wrapper.find('[data-slot="admin-empty-state"]').exists()).toBe(false);
    expect(wrapper.find('[data-slot="setup-checklist"]').exists()).toBe(false); // filters active: never the checklist
    const before = requests.length;
    const clear = wrapper.findAll("button").find((b) => b.text().includes("Clear filters"))!;
    await clear.trigger("click");
    await settle();
    expect(requests.length).toBeGreaterThan(before);
    expect(requests.at(-1)).toEqual({});
  });

  it("shows only the empty-state Card, with New product inside, when there are no perfumes at all", async () => {
    const wrapper = await mount();
    const card = wrapper.find('[data-slot="admin-empty-state"]');
    expect(card.exists()).toBe(true);
    expect(card.text()).toContain("No products yet");
    expect(card.find("svg.size-8").exists()).toBe(true);
    expect(card.find("a").text()).toContain("New product");
    // the checklist sits between the text and the New product button
    const html = card.element.innerHTML;
    expect(card.find('[data-slot="setup-checklist"]').exists()).toBe(true);
    expect(html.indexOf("No products yet")).toBeLessThan(html.indexOf('data-slot="setup-checklist"'));
    expect(html.indexOf('data-slot="setup-checklist"')).toBeLessThan(html.lastIndexOf("New product"));
    expect(wrapper.find("table").exists()).toBe(false);
    expect(wrapper.find('input[type="search"]').exists()).toBe(false);
    expect(wrapper.findAll("a").filter((a) => a.text().includes("New product"))).toHaveLength(1);
  });

  it("omits the New product button from the empty state without create-products", async () => {
    permissions = ["view-products"];
    const wrapper = await mount();
    expect(wrapper.find('[data-slot="admin-empty-state"]').text()).not.toContain("New product");
  });

  it("shows an inline alert with Retry when the list cannot be loaded", async () => {
    listStatus = 500;
    await mount();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("Products could not be loaded.");
    expect(byText("button", "Retry")).toBeDefined();
  });

  it("scrolls horizontally inside its container on small screens", async () => {
    items = [product()];
    const wrapper = await mount();
    expect(wrapper.find("div.overflow-x-auto").exists()).toBe(true);
  });
});

describe("Products list (fa)", () => {
  it("uses Persian text, Persian digits and the Jalali date, and prefers the Persian name and alias", async () => {
    items = [product()];
    const wrapper = await mount("/admin/products");
    const row = wrapper.find("tbody tr");
    expect(wrapper.text()).toContain("محصول جدید");
    expect(row.text()).toContain("عود سلطانی");
    expect(row.text()).toContain("تام فورد");
    expect(row.text()).toContain("منتشرشده");
    expect(row.text()).toContain("۲۸ مهر ۱۴۰۵");
    expect(wrapper.text()).toContain("نمایش ۱–۱ از ۱");
  });

  it("says 'No products yet' in Persian in the empty state", async () => {
    const wrapper = await mount("/admin/products");
    expect(wrapper.find('[data-slot="admin-empty-state"]').text()).toContain("هنوز محصولی وجود ندارد");
  });
});
