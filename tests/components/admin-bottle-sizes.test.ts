import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, ref } from "vue";
import { createError, getQuery, readBody } from "h3";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import BottleSizeFormDialog from "~/components/admin/BottleSizeFormDialog.vue";
import BottleSizesPage from "~/pages/admin/bottle-sizes/index.vue";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { AdminBottleSizeRow } from "~~/shared/schemas/admin-bottle-sizes";

const { toastSuccess, toastError } = vi.hoisted(() => ({ toastSuccess: vi.fn(), toastError: vi.fn() }));
vi.mock("vue-sonner", () => ({ toast: { success: toastSuccess, error: toastError } }));

const size = (over: Partial<AdminBottleSizeRow> = {}): AdminBottleSizeRow => ({
  id: "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a61",
  sizeMl: 50,
  enabled: true,
  createdAt: "2026-10-19T21:00:00.000Z",
  updatedAt: "2026-10-19T21:00:00.000Z",
  coverage: { publishedTotal: 0, publishedPriced: 0, draftMissing: 0, archivedMissing: 0 },
  pricedCount: 0,
  usage: { prices: 0, orderLines: 0 },
  ...over,
});

// A tiny in-memory server behind the registered endpoints.
let rows: AdminBottleSizeRow[] = [];
let listStatus = 200;
// The server's answer past the last page: no rows and the real total (25 rows, so two pages).
let pastTheEnd = false;
let writeError: { status: number; data: unknown } | null = null;
const requests: { method: string; url: string; query?: Record<string, unknown>; body?: unknown }[] = [];
registerEndpoint("/api/v1/auth/session", () => ({ loggedIn: true, user: { givenName: "Sara", familyName: null, isAdmin: true, permissions: ["manage-bottle-sizes"] } }));
registerEndpoint("/api/v1/admin/bottle-sizes", {
  method: "GET",
  handler: (event) => {
    const query = getQuery(event);
    requests.push({ method: "GET", url: event.path, query });
    if (listStatus !== 200) throw createError({ statusCode: listStatus, data: { code: "internal-error" } });
    if (pastTheEnd && Number(query.page ?? 1) > 2) return { items: [], total: 25, enabledCount: 0, page: Number(query.page), pageSize: 20 };
    return { items: rows, total: rows.length, enabledCount: rows.filter((row) => row.enabled).length, page: Number(query.page ?? 1), pageSize: 20 };
  },
});
registerEndpoint("/api/v1/admin/bottle-sizes", {
  method: "POST",
  handler: async (event) => {
    const body = await readBody(event);
    requests.push({ method: "POST", url: event.path, body });
    if (writeError) throw createError({ statusCode: writeError.status, data: writeError.data });
    const created = size({ id: "new-id", sizeMl: Number(body.sizeMl), enabled: false });
    rows.push(created);
    return created;
  },
});

for (const action of ["enable", "disable"] as const) {
  registerEndpoint(`/api/v1/admin/bottle-sizes/0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a61/${action}`, {
    method: "POST",
    handler: (event) => {
      requests.push({ method: "POST", url: event.path });
      if (writeError) throw createError({ statusCode: writeError.status, data: writeError.data });
      rows = rows.map((row) => (row.id === "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a61" ? { ...row, enabled: action === "enable" } : row));
      return rows.find((row) => row.id === "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a61");
    },
  });
}

registerEndpoint("/api/v1/admin/bottle-sizes/0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a61", {
  method: "DELETE",
  handler: (event) => {
    requests.push({ method: "DELETE", url: event.path });
    if (writeError) throw createError({ statusCode: writeError.status, data: writeError.data });
    rows = rows.filter((row) => row.id !== "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a61");
    event.node.res.statusCode = 204;
    return null;
  },
});

const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 60));
  await flushPromises();
};
const mounted: { unmount: () => void }[] = [];
// The locale comes from the route prefix (Persian is unprefixed), like in the app.
async function mount(component: object, options: { route?: string; props?: Record<string, unknown> } = {}) {
  const Host = defineComponent({ render: () => h(TooltipProvider, null, { default: () => h(component, options.props ?? {}) }) });
  const wrapper = await mountSuspended(Host, { attachTo: document.body, route: options.route ?? "/en/admin/bottle-sizes" });
  mounted.push(wrapper);
  await settle();
  return wrapper;
}
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"], [role="alertdialog"]');
const byText = (selector: string, text: string) => [...document.querySelectorAll<HTMLElement>(selector)].find((el) => el.textContent?.includes(text));
async function type(selector: string, value: string) {
  const input = document.querySelector<HTMLInputElement>(selector)!;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await settle();
}

beforeEach(() => {
  useNuxtApp().$queryClient.clear();
  rows = [];
  listStatus = 200;
  pastTheEnd = false;
  writeError = null;
  requests.length = 0;
  toastSuccess.mockReset();
  toastError.mockReset();
});
afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = "";
});

describe("BottleSizeFormDialog", () => {
  const Host = (onEvent: (name: string, row: AdminBottleSizeRow) => void = () => {}) =>
    defineComponent({
      setup() {
        const open = ref(true);
        return () => h(BottleSizeFormDialog, { open: open.value, "onUpdate:open": (value: boolean) => (open.value = value), onCreated: (s: AdminBottleSizeRow) => onEvent("created", s) });
      },
    });
  const submit = async () => {
    byText("button", "Create size")!.click();
    await settle();
  };

  it("creates a size from the typed millilitres (Persian digits too), closes, toasts, and reports created", async () => {
    const events: string[] = [];
    await mount(Host((name) => events.push(name)));
    await type("#bottle-size-ml", "۱۵");
    await submit();
    expect(requests.find((r) => r.method === "POST")?.body).toEqual({ sizeMl: 15 });
    expect(events).toEqual(["created"]);
    expect(toastSuccess).toHaveBeenCalledWith("Bottle size created.");
    expect(dialog()).toBeNull();
  });

  // One value per message; the schema unit test covers the full range of rejected values.
  it.each([
    ["", "Enter the size in millilitres."],
    ["abc", "Enter a whole number."],
    ["1001", "The size must be between 1 and 1000 ml."],
  ])("refuses %j without a request and says why", async (value, text) => {
    await mount(Host());
    await type("#bottle-size-ml", value);
    await submit();
    expect(requests.filter((r) => r.method === "POST")).toHaveLength(0);
    expect(document.querySelector("#bottle-size-ml-error")?.textContent).toContain(text);
    expect(document.querySelector("#bottle-size-ml")?.getAttribute("aria-invalid")).toBe("true");
  });

  it("shows a duplicate size as a field error and keeps the dialog open", async () => {
    writeError = { status: 409, data: { code: "duplicate_size", fieldErrors: { sizeMl: ["duplicate_size"] } } };
    await mount(Host());
    await type("#bottle-size-ml", "50");
    await submit();
    expect(document.querySelector("#bottle-size-ml-error")?.textContent).toContain("This size already exists.");
    expect(dialog()).not.toBeNull();
    expect(toastError).not.toHaveBeenCalled();
  });

  it("toasts when the request fails without a field error", async () => {
    writeError = { status: 500, data: { code: "internal-error" } };
    await mount(Host());
    await type("#bottle-size-ml", "15");
    await submit();
    expect(toastError).toHaveBeenCalledWith("The bottle size could not be saved. Try again.");
    expect(dialog()).not.toBeNull();
  });

  it("keeps the millilitres field left-to-right", async () => {
    await mount(Host(), { route: "/admin/bottle-sizes" });
    expect(document.querySelector("#bottle-size-ml")?.getAttribute("dir")).toBe("ltr");
  });
});

describe("Bottle sizes page (en)", () => {
  it("lists the sizes with status and coverage", async () => {
    rows = [
      size({ id: "a", sizeMl: 50, enabled: true, pricedCount: 7 }),
      size({ id: "b", sizeMl: 15, enabled: false, coverage: { publishedTotal: 12, publishedPriced: 9, draftMissing: 2, archivedMissing: 1 } }),
    ];
    const wrapper = await mount(BottleSizesPage);
    const text = wrapper.text();
    expect(text).toContain("50 ml");
    expect(text).toContain("Enabled");
    expect(text).toContain("Priced on 7 perfumes");
    expect(text).toContain("15 ml");
    expect(text).toContain("Disabled");
    expect(text).toContain("9 of 12 published perfumes priced");
    expect(text).toContain("3 draft or archived perfumes have no price yet");
    expect(text).toContain("20 Oct 2026");
    expect(text).toContain("Showing 1–2 of 2");
    expect(wrapper.find("h1").text()).toBe("Bottle sizes");
    byText("button", "New size")!.click();
    await settle();
    expect(dialog()?.textContent).toContain("New bottle size");
  });

  it("says when a disabled size has no published perfumes to price", async () => {
    rows = [size({ enabled: false })];
    const wrapper = await mount(BottleSizesPage);
    expect(wrapper.text()).toContain("No published perfumes");
  });

  it("shows the empty state Card with a New size button and no table", async () => {
    const wrapper = await mount(BottleSizesPage);
    expect(wrapper.text()).toContain("No bottle sizes yet");
    expect(wrapper.find("table").exists()).toBe(false);
    expect(wrapper.findAll("button").filter((button) => button.text().includes("New size"))).toHaveLength(1);
    byText("button", "New size")!.click();
    await settle();
    expect(dialog()?.textContent).toContain("New bottle size");
  });

  it("sends the page from the URL and offers no search", async () => {
    rows = [size()];
    const wrapper = await mount(BottleSizesPage, { route: "/en/admin/bottle-sizes?page=2" });
    expect(requests.find((r) => r.method === "GET")?.query).toMatchObject({ page: "2" });
    expect(wrapper.find('input[type="search"], [role="searchbox"]').exists()).toBe(false);
  });

  it("moves a page past the end to the last page", async () => {
    rows = [size()];
    pastTheEnd = true;
    await mount(BottleSizesPage, { route: "/en/admin/bottle-sizes?page=9" });
    await vi.waitFor(() => expect(useRoute().query.page).toBe("2"), { timeout: 3000 });
  });

  it("shows an inline alert with Retry when the list cannot be loaded", async () => {
    listStatus = 500;
    await mount(BottleSizesPage);
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("Bottle sizes could not be loaded.");
    expect(byText("button", "Retry")).toBeDefined();
  });

  it("refreshes the list after a size is created", async () => {
    rows = [size()];
    const wrapper = await mount(BottleSizesPage);
    byText("button", "New size")!.click();
    await settle();
    await type("#bottle-size-ml", "15");
    byText("button", "Create size")!.click();
    await settle();
    expect(wrapper.text()).toContain("15 ml");
  });
});

describe("Bottle sizes page: enable and disable", () => {
  const OTHER = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a62";
  const openMenu = async (wrapper: Awaited<ReturnType<typeof mount>>, index = 0) => {
    await wrapper.findAll("button[aria-haspopup=menu]")[index]!.trigger("keydown", { key: "Enter" });
    await settle();
  };
  const menuItem = (text: string) => byText('[role="menuitem"]', text);

  it("offers only Disable on an enabled size, and asks before disabling it", async () => {
    rows = [size({ sizeMl: 50, enabled: true }), size({ id: OTHER, sizeMl: 100, enabled: true })];
    const wrapper = await mount(BottleSizesPage);
    await openMenu(wrapper);
    expect(menuItem("Enable")).toBeUndefined();
    menuItem("Disable")!.click();
    await settle();
    const confirmation = dialog()!;
    expect(confirmation.textContent).toContain("Disable 50 ml?");
    expect(confirmation.textContent).toContain("Orders awaiting payment and all order history stay as they are");
    expect(confirmation.querySelector('[data-slot="last-enabled-warning"]')).toBeNull();
    expect(requests.filter((r) => r.method === "POST")).toHaveLength(0);
    byText('[role="alertdialog"] button', "Disable size")!.click();
    await settle();
    expect(requests.filter((r) => r.method === "POST").map((r) => r.url)).toEqual([expect.stringMatching(/4a61\/disable$/)]);
    expect(toastSuccess).toHaveBeenCalledWith("50 ml disabled.");
    expect(wrapper.find("tbody tr").text()).toContain("Disabled");
  });

  it("warns that shoppers cannot buy anything when the last enabled size is being disabled", async () => {
    rows = [size({ sizeMl: 50, enabled: true }), size({ id: OTHER, sizeMl: 100, enabled: false })];
    const wrapper = await mount(BottleSizesPage);
    await openMenu(wrapper);
    menuItem("Disable")!.click();
    await settle();
    expect(dialog()?.querySelector('[data-slot="last-enabled-warning"]')?.textContent).toContain("shoppers cannot buy anything");
    byText('[role="alertdialog"] button', "Disable size")!.click();
    await settle();
    expect(toastSuccess).toHaveBeenCalledWith("50 ml disabled.");
  });

  it("explains why Enable is disabled while published perfumes lack the price", async () => {
    rows = [size({ enabled: false, coverage: { publishedTotal: 5, publishedPriced: 3, draftMissing: 0, archivedMissing: 0 } })];
    const wrapper = await mount(BottleSizesPage);
    await openMenu(wrapper);
    const enableItem = menuItem("Enable")!;
    expect(enableItem.getAttribute("data-disabled")).not.toBeNull();
    expect(enableItem.getAttribute("aria-description")).toBe("2 published perfumes still need a price");
    enableItem.click();
    await settle();
    expect(requests.filter((r) => r.method === "POST")).toHaveLength(0);
  });

  it("enables a size with every published perfume priced, and shows it as Enabled", async () => {
    rows = [size({ sizeMl: 15, enabled: false, coverage: { publishedTotal: 5, publishedPriced: 5, draftMissing: 2, archivedMissing: 0 } })];
    const wrapper = await mount(BottleSizesPage);
    await openMenu(wrapper);
    menuItem("Enable")!.click();
    await settle();
    expect(requests.filter((r) => r.method === "POST").map((r) => r.url)).toEqual([expect.stringMatching(/4a61\/enable$/)]);
    expect(toastSuccess).toHaveBeenCalledWith("15 ml enabled.");
    expect(wrapper.find("tbody tr").text()).toContain("Enabled");
  });

  it("tells the admin when the server still refuses to enable", async () => {
    rows = [size({ enabled: false })];
    writeError = { status: 422, data: { code: "prices_incomplete", missingCount: 3 } };
    const wrapper = await mount(BottleSizesPage);
    await openMenu(wrapper);
    menuItem("Enable")!.click();
    await settle();
    expect(toastError).toHaveBeenCalledWith("3 published perfumes still need a price");
  });

  it("says the size changed when the server answers invalid_transition", async () => {
    rows = [size({ enabled: false })];
    writeError = { status: 409, data: { code: "invalid_transition" } };
    const wrapper = await mount(BottleSizesPage);
    await openMenu(wrapper);
    menuItem("Enable")!.click();
    await settle();
    expect(toastError).toHaveBeenCalledWith("This size was changed in the meantime. The list has been refreshed.");
  });
});

describe("Bottle sizes page: delete", () => {
  const openMenu = async (wrapper: Awaited<ReturnType<typeof mount>>) => {
    await wrapper.find("button[aria-haspopup=menu]").trigger("keydown", { key: "Enter" });
    await settle();
  };
  const menuItem = (text: string) => byText('[role="menuitem"]', text);

  it("offers no Delete on an enabled size", async () => {
    rows = [size({ enabled: true })];
    const wrapper = await mount(BottleSizesPage);
    await openMenu(wrapper);
    expect(menuItem("Delete")).toBeUndefined();
  });

  it.each([
    [{ prices: 3, orderLines: 1 }, "Used by 3 prices and 1 order line"],
    [{ prices: 1, orderLines: 0 }, "Used by 1 price"],
  ])("disables Delete for a used size and says why (%j)", async (usage, reason) => {
    rows = [size({ enabled: false, usage })];
    const wrapper = await mount(BottleSizesPage);
    await openMenu(wrapper);
    const item = menuItem("Delete")!;
    expect(item.getAttribute("data-disabled")).not.toBeNull();
    expect(item.getAttribute("aria-description")).toBe(reason);
    item.click();
    await settle();
    expect(dialog()).toBeNull();
    expect(requests.filter((r) => r.method === "DELETE")).toHaveLength(0);
  });

  it("deletes an unused disabled size after confirmation and refreshes the list", async () => {
    rows = [size({ sizeMl: 15, enabled: false })];
    const wrapper = await mount(BottleSizesPage);
    await openMenu(wrapper);
    menuItem("Delete")!.click();
    await settle();
    expect(dialog()?.textContent).toContain("Delete 15 ml?");
    expect(dialog()?.textContent).toContain("15 ml will be permanently removed.");
    expect(requests.filter((r) => r.method === "DELETE")).toHaveLength(0);
    byText('[role="alertdialog"] button', "Delete size")!.click();
    await settle();
    expect(requests.some((r) => r.method === "DELETE")).toBe(true);
    expect(toastSuccess).toHaveBeenCalledWith("15 ml deleted.");
    expect(wrapper.text()).toContain("No bottle sizes yet");
  });

  it("explains a 409 in_use answer from the server", async () => {
    rows = [size({ enabled: false })];
    writeError = { status: 409, data: { code: "in_use" } };
    const wrapper = await mount(BottleSizesPage);
    await openMenu(wrapper);
    menuItem("Delete")!.click();
    await settle();
    byText('[role="alertdialog"] button', "Delete size")!.click();
    await settle();
    expect(toastError).toHaveBeenCalledWith("This size is used by prices or orders and cannot be deleted.");
  });
});

describe("Bottle sizes page (fa)", () => {
  it("uses Persian text, Persian digits and the Jalali date", async () => {
    rows = [size({ sizeMl: 50, pricedCount: 12 })];
    const wrapper = await mount(BottleSizesPage, { route: "/admin/bottle-sizes" });
    expect(wrapper.text()).toContain("اندازه جدید");
    expect(wrapper.text()).toContain("۵۰ میلی‌لیتر");
    expect(wrapper.text()).toContain("قیمت‌گذاری‌شده برای ۱۲ عطر");
    expect(wrapper.text()).toContain("۲۸ مهر ۱۴۰۵");
    expect(wrapper.text()).toContain("نمایش ۱–۱ از ۱");
  });
});

describe("Bottle sizes page card view", () => {
  it("shows each size as a row card with its status badge, coverage and the drafts line", async () => {
    rows = [
      size({ pricedCount: 12 }),
      size({ id: "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a62", sizeMl: 75, enabled: false, coverage: { publishedTotal: 5, publishedPriced: 2, draftMissing: 1, archivedMissing: 1 } }),
    ];
    const wrapper = await mount(BottleSizesPage);
    expect(wrapper.find("table").exists()).toBe(true);
    byText("[data-slot=view-switch] button", "Cards")!.click();
    await settle();
    const cards = wrapper.findAll("[data-slot=row-card]");
    expect(cards.map((card) => card.find("h2").text())).toEqual(["50 ml", "75 ml"]);
    expect(cards[0]!.text()).toContain("Enabled");
    expect(cards[0]!.text()).toContain("Priced on 12 perfumes");
    expect(cards[1]!.text()).toContain("Disabled");
    expect(cards[1]!.text()).toContain("2 of 5 published perfumes priced");
    expect(cards[1]!.text()).toContain("2 draft or archived perfumes have no price yet");
  });
});
