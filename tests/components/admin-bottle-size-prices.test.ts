import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import { createError, getQuery, readBody } from "h3";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import PricePanelPage from "~/pages/admin/bottle-sizes/[id]/prices.vue";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { AdminBottleSizePricePanel, AdminBottleSizePriceRow } from "~~/shared/schemas/admin-bottle-sizes";

const { toastSuccess, toastError } = vi.hoisted(() => ({ toastSuccess: vi.fn(), toastError: vi.fn() }));
vi.mock("vue-sonner", () => ({ toast: { success: toastSuccess, error: toastError } }));

const SIZE = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a61";
const row = (n: number, over: Partial<AdminBottleSizePriceRow> = {}): AdminBottleSizePriceRow => ({
  perfumeId: `0190a1b2-c3d4-7e5f-8a9b-${String(n).padStart(12, "0")}`,
  name: { fa: `عطر ${n}`, en: `Perfume ${n}` },
  status: "published",
  availability: "available",
  priceToman: null,
  ...over,
});

// A tiny in-memory server behind the registered endpoints.
let permissions = ["manage-bottle-sizes", "manage-product-prices", "edit-products"];
let items: AdminBottleSizePriceRow[] = [];
let coverage = { publishedTotal: 2, publishedPriced: 0, draftMissing: 0, archivedMissing: 0 };
let readError: { status: number; data: unknown } | null = null;
let writeError: { status: number; data: unknown } | null = null;
let enableError: { status: number; data: unknown } | null = null;
const requests: { method: string; url: string; query?: Record<string, unknown>; body?: unknown }[] = [];
registerEndpoint("/api/v1/auth/session", () => ({ loggedIn: true, user: { givenName: "Sara", familyName: null, isAdmin: true, permissions } }));
registerEndpoint(`/api/v1/admin/bottle-sizes/${SIZE}/prices`, {
  method: "GET",
  handler: (event) => {
    const query = getQuery(event);
    requests.push({ method: "GET", url: event.path, query });
    if (readError) throw createError({ statusCode: readError.status, data: readError.data });
    const page = Number(query.page ?? 1);
    return { size: { id: SIZE, sizeMl: 15, enabled: false }, coverage, items: items.slice((page - 1) * 20, page * 20), total: items.length, page, pageSize: 20 } satisfies AdminBottleSizePricePanel;
  },
});
registerEndpoint(`/api/v1/admin/bottle-sizes/${SIZE}/prices`, {
  method: "PUT",
  handler: async (event) => {
    const body = await readBody(event);
    requests.push({ method: "PUT", url: event.path, body });
    if (writeError) throw createError({ statusCode: writeError.status, data: writeError.data });
    const entries = Object.entries(body.prices as Record<string, number>);
    items = items.map((item) => (item.perfumeId in body.prices ? { ...item, priceToman: body.prices[item.perfumeId] } : item));
    return { updated: entries.length };
  },
});
registerEndpoint(`/api/v1/admin/bottle-sizes/${SIZE}/enable`, {
  method: "POST",
  handler: (event) => {
    requests.push({ method: "POST", url: event.path });
    if (enableError) throw createError({ statusCode: enableError.status, data: enableError.data });
    return { id: SIZE, sizeMl: 15, enabled: true };
  },
});
registerEndpoint("/api/v1/admin/bottle-sizes", () => ({ items: [], total: 0, enabledCount: 0, page: 1, pageSize: 20 }));

const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 60));
  await flushPromises();
};
const mounted: { unmount: () => void }[] = [];
async function mount(route = `/en/admin/bottle-sizes/${SIZE}/prices`) {
  const Host = defineComponent({ render: () => h(TooltipProvider, null, { default: () => h(PricePanelPage) }) });
  const wrapper = await mountSuspended(Host, { attachTo: document.body, route });
  mounted.push(wrapper);
  await settle();
  return wrapper;
}
const dialog = () => document.querySelector<HTMLElement>('[role="alertdialog"]');
const byText = (selector: string, text: string) => [...document.querySelectorAll<HTMLElement>(selector)].find((el) => el.textContent?.includes(text));
const input = (n: number) => document.querySelector<HTMLInputElement>(`#price-${row(n).perfumeId}`)!;
async function type(el: HTMLInputElement, value: string) {
  el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  await settle();
}
const puts = () => requests.filter((r) => r.method === "PUT");

beforeEach(() => {
  useNuxtApp().$queryClient.clear();
  permissions = ["manage-bottle-sizes", "manage-product-prices", "edit-products"];
  items = [row(1), row(2, { availability: "unavailable" })];
  coverage = { publishedTotal: 2, publishedPriced: 0, draftMissing: 0, archivedMissing: 0 };
  readError = null;
  writeError = null;
  enableError = null;
  requests.length = 0;
  toastSuccess.mockReset();
  toastError.mockReset();
});
afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = "";
});

describe("Bottle size price panel", () => {
  it("shows the size, its coverage, and a labelled Toman field for each perfume that lacks a price", async () => {
    coverage = { publishedTotal: 5, publishedPriced: 3, draftMissing: 2, archivedMissing: 1 };
    const wrapper = await mount();
    expect(wrapper.find("h1").text()).toBe("Prices for 15 ml");
    expect(wrapper.text()).toContain("3 of 5 published perfumes priced");
    expect(wrapper.text()).toContain("3 draft or archived perfumes also have no price yet");
    expect(wrapper.text()).toContain("Perfume 1");
    expect(wrapper.text()).toContain("Unavailable");
    expect(input(1).getAttribute("aria-label")).toBe("Price of Perfume 1 for 15 ml");
    expect(wrapper.text()).toContain("Toman");
    expect(requests.find((r) => r.method === "GET")?.query).toMatchObject({ scope: "missing", page: "1" });
  });

  it("links a perfume to its product page only for an admin who may edit products", async () => {
    let wrapper = await mount();
    expect(wrapper.find(`a[href$="/admin/products/${row(1).perfumeId}"]`).exists()).toBe(true);
    wrapper.unmount();
    permissions = ["manage-bottle-sizes", "manage-product-prices"];
    useNuxtApp().$queryClient.clear();
    wrapper = await mount();
    expect(wrapper.text()).toContain("Perfume 1");
    expect(wrapper.find(`a[href$="/admin/products/${row(1).perfumeId}"]`).exists()).toBe(false);
  });

  it("falls back to the other language's name, or Untitled draft", async () => {
    items = [row(1, { name: { fa: "عود", en: null } }), row(2, { name: { fa: null, en: null }, status: "draft" })];
    const wrapper = await mount();
    expect(wrapper.text()).toContain("عود");
    expect(wrapper.text()).toContain("(no English name)");
    expect(wrapper.text()).toContain("Untitled draft");
  });

  it("saves only the entered prices, leaves blank cells alone, then clears the entries and confirms", async () => {
    const wrapper = await mount();
    expect(byText("button", "Save prices")!.hasAttribute("disabled")).toBe(true);
    await type(input(1), "۱٬۵۰۰٬۰۰۰");
    expect(input(1).value).toBe("1,500,000");
    expect(wrapper.text()).toContain("1 unsaved price");
    byText("button", "Save prices")!.click();
    await settle();
    expect(puts()).toHaveLength(1);
    expect(puts()[0]!.body).toEqual({ prices: { [row(1).perfumeId]: 1_500_000 } });
    expect(toastSuccess).toHaveBeenCalledWith("1 price saved.");
    expect(input(1).value).toBe("");
    expect(byText("button", "Save prices")!.hasAttribute("disabled")).toBe(true);
  });

  it("shows the typed price grouped in thousands, sends plain digits, and keeps the caret after the same digit", async () => {
    await mount();
    await type(input(1), "1234567");
    expect(input(1).value).toBe("1,234,567");
    input(1).value = "1,2x34,567";
    input(1).setSelectionRange(4, 4);
    input(1).dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
    expect(input(1).value).toBe("1,234,567");
    expect(input(1).selectionStart).toBe(3);
    byText("button", "Save prices")!.click();
    await settle();
    expect(puts()[0]!.body).toEqual({ prices: { [row(1).perfumeId]: 1_234_567 } });
  });

  it("sends several entries in one save and counts them", async () => {
    await mount();
    await type(input(1), "90000");
    await type(input(2), "95000");
    byText("button", "Save prices")!.click();
    await settle();
    expect(puts()[0]!.body).toEqual({ prices: { [row(1).perfumeId]: 90_000, [row(2).perfumeId]: 95_000 } });
    expect(toastSuccess).toHaveBeenCalledWith("2 prices saved.");
  });

  it("refuses a zero price next to its field without sending anything", async () => {
    await mount();
    await type(input(1), "0");
    byText("button", "Save prices")!.click();
    await settle();
    expect(puts()).toHaveLength(0);
    expect(document.querySelector(`#price-${row(1).perfumeId}-error`)?.textContent).toContain("Enter a whole number greater than zero.");
    expect(input(1).getAttribute("aria-invalid")).toBe("true");
    await type(input(1), "5");
    expect(document.querySelector(`#price-${row(1).perfumeId}-error`)).toBeNull();
  });

  it("shows a server field error on the offending row and keeps the entries", async () => {
    writeError = { status: 400, data: { code: "validation_failed", fieldErrors: { [`prices.${row(2).perfumeId}`]: ["not_found"] } } };
    await mount();
    await type(input(1), "90000");
    await type(input(2), "95000");
    byText("button", "Save prices")!.click();
    await settle();
    expect(document.querySelector(`#price-${row(2).perfumeId}-error`)?.textContent).toContain("This perfume no longer exists.");
    expect(input(1).value).toBe("90,000");
    expect(toastError).not.toHaveBeenCalled();
  });

  it("toasts when saving fails without a field error", async () => {
    writeError = { status: 500, data: { code: "internal-error" } };
    await mount();
    await type(input(1), "90000");
    byText("button", "Save prices")!.click();
    await settle();
    expect(toastError).toHaveBeenCalledWith("The prices could not be saved. Try again.");
    expect(input(1).value).toBe("90,000");
  });

  it("switches between the two scopes through the URL", async () => {
    const wrapper = await mount();
    expect(byText("button", "Needs a price")!.getAttribute("aria-pressed")).toBe("true");
    byText("button", "All perfumes")!.click();
    await settle();
    expect(requests.filter((r) => r.method === "GET").at(-1)?.query).toMatchObject({ scope: "all" });
    expect(useRoute().query.scope).toBe("all");
    expect(wrapper.text()).toContain("Perfume 1");
  });

  it("keeps Enable disabled, with the reason, while published perfumes still lack the price", async () => {
    coverage = { publishedTotal: 2, publishedPriced: 1, draftMissing: 0, archivedMissing: 0 };
    await mount();
    const enable = byText("button", "Enable size")!;
    expect(enable.hasAttribute("disabled")).toBe(true);
    expect(enable.getAttribute("aria-description")).toBe("1 published perfume still needs a price");
  });

  it("keeps Enable disabled while there are unsaved entries", async () => {
    coverage = { publishedTotal: 2, publishedPriced: 2, draftMissing: 1, archivedMissing: 0 };
    await mount();
    expect(byText("button", "Enable size")!.hasAttribute("disabled")).toBe(false);
    await type(input(1), "90000");
    const enable = byText("button", "Enable size")!;
    expect(enable.hasAttribute("disabled")).toBe(true);
    expect(enable.getAttribute("aria-description")).toBe("Save your prices first.");
  });

  it("enables the size once every published perfume is priced, and returns to the list", async () => {
    coverage = { publishedTotal: 2, publishedPriced: 2, draftMissing: 0, archivedMissing: 0 };
    items = [];
    await mount();
    expect(document.body.textContent).toContain("Every perfume has a price for 15 ml.");
    byText("button", "Enable size")!.click();
    await settle();
    expect(requests.some((r) => r.method === "POST" && r.url.endsWith("/enable"))).toBe(true);
    expect(toastSuccess).toHaveBeenCalledWith("15 ml enabled.");
    await vi.waitFor(() => expect(useRoute().path).toBe("/en/admin/bottle-sizes"), { timeout: 3000 });
  });

  it("says so when the server still refuses to enable", async () => {
    coverage = { publishedTotal: 2, publishedPriced: 2, draftMissing: 0, archivedMissing: 0 };
    items = [];
    enableError = { status: 422, data: { code: "prices_incomplete", missingCount: 1 } };
    await mount();
    byText("button", "Enable size")!.click();
    await settle();
    expect(toastError).toHaveBeenCalledWith("Some published perfumes still have no price for this size.");
    expect(useRoute().path).toContain("/prices");
  });

  it("explains an empty store of perfumes", async () => {
    coverage = { publishedTotal: 0, publishedPriced: 0, draftMissing: 0, archivedMissing: 0 };
    items = [];
    await mount();
    expect(document.body.textContent).toContain("There are no perfumes to price for 15 ml yet.");
  });

  it("points back to the list for a size that is already enabled", async () => {
    readError = { status: 409, data: { code: "invalid_transition" } };
    const wrapper = await mount();
    expect(wrapper.find('[data-slot="size-enabled-notice"]').text()).toContain("already enabled");
    expect(wrapper.find('[data-slot="size-enabled-notice"] a').attributes("href")).toBe("/en/admin/bottle-sizes");
  });

  it("says when the size no longer exists, and offers Retry on other failures", async () => {
    readError = { status: 404, data: { code: "not_found" } };
    const wrapper = await mount();
    expect(wrapper.find('[data-slot="size-missing-notice"]').exists()).toBe(true);
    wrapper.unmount();
    useNuxtApp().$queryClient.clear();
    readError = { status: 500, data: { code: "internal-error" } };
    await mount();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("The prices could not be loaded.");
    expect(byText("button", "Retry")).toBeDefined();
  });

  it("shows the forbidden alert and asks for nothing without the price permission", async () => {
    permissions = ["manage-bottle-sizes"];
    const wrapper = await mount();
    expect(wrapper.find('[data-slot="admin-forbidden"]').exists()).toBe(true);
    expect(requests.filter((r) => r.method === "GET")).toHaveLength(0);
  });

  // The leave guard (onBeforeRouteUpdate / onBeforeRouteLeave) needs the page to be rendered by the router view,
  // so it is covered in the browser spec (tests/e2e/admin-bottle-sizes.spec.ts).
  it("does not ask when nothing was entered", async () => {
    await mount();
    byText("button", "All perfumes")!.click();
    await settle();
    expect(dialog()).toBeNull();
    expect(useRoute().query.scope).toBe("all");
  });
});

describe("Bottle size price panel (fa)", () => {
  it("uses Persian text, Persian digits and the right-to-left unit", async () => {
    coverage = { publishedTotal: 5, publishedPriced: 3, draftMissing: 0, archivedMissing: 0 };
    const wrapper = await mount(`/admin/bottle-sizes/${SIZE}/prices`);
    expect(wrapper.find("h1").text()).toBe("قیمت‌های ۱۵ میلی‌لیتر");
    expect(wrapper.text()).toContain("۳ از ۵ عطر منتشرشده قیمت‌گذاری شده");
    expect(wrapper.text()).toContain("ذخیره قیمت‌ها");
    expect(wrapper.text()).toContain("تومان");
  });
});
