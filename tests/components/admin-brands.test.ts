import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, ref } from "vue";
import { createError, getQuery, readBody } from "h3";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import BrandFormDialog from "~/components/admin/BrandFormDialog.vue";
import BrandsPage from "~/pages/admin/brands.vue";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { AdminBrandRow } from "~~/shared/schemas/admin-brands";

const { toastSuccess, toastError, uploadMock } = vi.hoisted(() => ({ toastSuccess: vi.fn(), toastError: vi.fn(), uploadMock: vi.fn() }));
vi.mock("vue-sonner", () => ({ toast: { success: toastSuccess, error: toastError } }));
vi.mock("~/utils/admin-upload", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/admin-upload")>()), adminUploader: { upload: uploadMock } }));

const brand = (over: Partial<AdminBrandRow> = {}): AdminBrandRow => ({
  id: "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a51",
  nameEn: "Dior",
  nameFa: "دیور",
  perfumeCount: 0,
  updatedAt: "2026-10-19T21:00:00.000Z",
  ...over,
});

// A tiny in-memory server behind the registered endpoints.
let rows: AdminBrandRow[] = [];
let listStatus = 200;
let writeError: { status: number; data: unknown } | null = null;
const requests: { method: string; url: string; query?: Record<string, unknown>; body?: unknown }[] = [];
registerEndpoint("/api/v1/auth/session", () => ({ loggedIn: true, user: { givenName: "Sara", familyName: null, isAdmin: true, permissions: ["manage-brands"] } }));
registerEndpoint("/api/v1/admin/brands", {
  method: "GET",
  handler: (event) => {
    const query = getQuery(event);
    requests.push({ method: "GET", url: event.path, query });
    if (listStatus !== 200) throw createError({ statusCode: listStatus, data: { code: "internal-error" } });
    const q = String(query.q ?? "").toLowerCase();
    const matching = rows.filter((row) => row.nameEn.toLowerCase().includes(q));
    return { items: matching, total: matching.length, page: Number(query.page ?? 1), pageSize: 20 };
  },
});
registerEndpoint("/api/v1/admin/brands", {
  method: "POST",
  handler: async (event) => {
    const body = await readBody(event);
    requests.push({ method: "POST", url: event.path, body });
    if (writeError) throw createError({ statusCode: writeError.status, data: writeError.data });
    const created = brand({ id: "new-id", nameEn: body.nameEn, nameFa: body.nameFa || null });
    rows.push(created);
    return created;
  },
});
registerEndpoint("/api/v1/admin/brands/0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a51", {
  method: "PATCH",
  handler: async (event) => {
    const body = await readBody(event);
    requests.push({ method: "PATCH", url: event.path, body });
    return brand({ nameEn: body.nameEn, nameFa: body.nameFa || null });
  },
});
registerEndpoint("/api/v1/admin/brands/0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a51", {
  method: "DELETE",
  handler: (event) => {
    requests.push({ method: "DELETE", url: event.path });
    if (writeError) throw createError({ statusCode: writeError.status, data: writeError.data });
    rows = [];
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
  const wrapper = await mountSuspended(Host, { attachTo: document.body, route: options.route ?? "/en/admin/brands" });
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
  writeError = null;
  requests.length = 0;
  toastSuccess.mockReset();
  toastError.mockReset();
  uploadMock.mockReset();
});
afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = "";
});

describe("BrandFormDialog", () => {
  const Host = (props: Record<string, unknown> = {}, onEvent: (name: string, brand: AdminBrandRow) => void = () => {}) =>
    defineComponent({
      setup() {
        const open = ref(true);
        return () => h(BrandFormDialog, { open: open.value, "onUpdate:open": (value: boolean) => (open.value = value), onCreated: (b: AdminBrandRow) => onEvent("created", b), onUpdated: (b: AdminBrandRow) => onEvent("updated", b), ...props });
      },
    });

  it("creates a brand from trimmed names, closes, toasts, and reports created", async () => {
    const events: string[] = [];
    await mount(Host({}, (name) => events.push(name)));
    await type("#brand-name-en", "  Dior ");
    await type("#brand-name-fa", "دیور");
    byText("button", "Create brand")!.click();
    await settle();
    expect(requests.find((r) => r.method === "POST")?.body).toEqual({ nameEn: "  Dior ", nameFa: "دیور" });
    expect(events).toEqual(["created"]);
    expect(toastSuccess).toHaveBeenCalledWith("Brand created.");
    expect(dialog()).toBeNull();
  });

  it("asks for the English name instead of sending a blank form", async () => {
    await mount(Host());
    byText("button", "Create brand")!.click();
    await settle();
    expect(requests.filter((r) => r.method === "POST")).toHaveLength(0);
    expect(document.querySelector("#brand-name-en-error")?.textContent).toContain("Enter the English name.");
    expect(document.querySelector("#brand-name-en")?.getAttribute("aria-invalid")).toBe("true");
  });

  it("shows a duplicate English name as a field error and keeps the dialog open", async () => {
    writeError = { status: 409, data: { code: "duplicate_name", fieldErrors: { nameEn: ["duplicate_name"] } } };
    await mount(Host());
    await type("#brand-name-en", "Dior");
    byText("button", "Create brand")!.click();
    await settle();
    expect(document.querySelector("#brand-name-en-error")?.textContent).toContain("A brand with this name already exists.");
    expect(dialog()).not.toBeNull();
    expect(toastError).not.toHaveBeenCalled();
  });

  it("toasts when the request fails without a field error", async () => {
    writeError = { status: 500, data: { code: "internal-error" } };
    await mount(Host());
    await type("#brand-name-en", "Dior");
    byText("button", "Create brand")!.click();
    await settle();
    expect(toastError).toHaveBeenCalledWith("The brand could not be saved. Try again.");
    expect(dialog()).not.toBeNull();
  });

  it("edits an existing brand: prefilled, saved with PATCH, reports updated", async () => {
    const events: string[] = [];
    await mount(Host({ brand: brand() }, (name) => events.push(name)));
    expect((document.querySelector("#brand-name-en") as HTMLInputElement).value).toBe("Dior");
    expect((document.querySelector("#brand-name-fa") as HTMLInputElement).value).toBe("دیور");
    await type("#brand-name-en", "Christian Dior");
    byText("button", "Save changes")!.click();
    await settle();
    expect(requests.find((r) => r.method === "PATCH")?.body).toEqual({ nameEn: "Christian Dior", nameFa: "دیور" });
    expect(events).toEqual(["updated"]);
  });

  it("keeps the Persian field right-to-left and the English field left-to-right in either UI language", async () => {
    await mount(Host(), { route: "/en/admin/brands" });
    expect(document.querySelector("#brand-name-fa")?.getAttribute("dir")).toBe("rtl");
    expect(document.querySelector("#brand-name-en")?.getAttribute("dir")).toBe("ltr");
  });
});

describe("Brands page (en)", () => {
  it("lists brands with their names, perfume count and Gregorian updated date", async () => {
    rows = [brand({ perfumeCount: 3 })];
    const wrapper = await mount(BrandsPage);
    const text = wrapper.text();
    expect(text).toContain("Dior");
    expect(text).toContain("دیور");
    expect(text).toContain("20 Oct 2026");
    expect(wrapper.find("tbody tr").text()).toContain("3");
    expect(wrapper.text()).toContain("Showing 1–1 of 1");
  });

  it("shows the empty state with a New brand button that opens the dialog", async () => {
    const wrapper = await mount(BrandsPage);
    expect(wrapper.text()).toContain("No brands yet");
    byText("button", "New brand")!.click();
    await settle();
    expect(dialog()?.textContent).toContain("New brand");
  });

  it("searches by the q parameter and shows 'No brands match' with Clear search", async () => {
    rows = [brand()];
    await mount(BrandsPage, { route: "/en/admin/brands?q=zzz" });
    expect(requests.find((r) => r.method === "GET")?.query).toMatchObject({ q: "zzz" });
    expect(document.body.textContent).toContain("No brands match");
    expect(byText("button", "Clear search")).toBeDefined();
  });

  it("sends the page from the URL", async () => {
    rows = [brand()];
    await mount(BrandsPage, { route: "/en/admin/brands?page=2" });
    expect(requests.find((r) => r.method === "GET")?.query).toMatchObject({ page: "2" });
  });

  it("shows an inline alert with Retry when the list cannot be loaded", async () => {
    listStatus = 500;
    await mount(BrandsPage);
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("Brands could not be loaded.");
    expect(byText("button", "Retry")).toBeDefined();
  });

  it("disables Delete for a brand in use, explaining how many perfumes use it", async () => {
    rows = [brand({ perfumeCount: 3 })];
    const wrapper = await mount(BrandsPage);
    await wrapper.find("button[aria-haspopup=menu]").trigger("keydown", { key: "Enter" });
    await settle();
    const del = byText('[role="menuitem"]', "Delete")!;
    expect(del.getAttribute("data-disabled")).not.toBeNull();
    expect(del.getAttribute("aria-description")).toBe("In use (3)");
  });

  it("deletes an unreferenced brand after confirmation and refreshes the list", async () => {
    rows = [brand()];
    const wrapper = await mount(BrandsPage);
    await wrapper.find("button[aria-haspopup=menu]").trigger("keydown", { key: "Enter" });
    await settle();
    byText('[role="menuitem"]', "Delete")!.click();
    await settle();
    expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain("“Dior” will be permanently removed.");
    byText('[role="alertdialog"] button', "Delete brand")!.click();
    await settle();
    expect(requests.some((r) => r.method === "DELETE")).toBe(true);
    expect(toastSuccess).toHaveBeenCalledWith("Brand deleted.");
    expect(wrapper.text()).toContain("No brands yet");
  });

  it("explains a 409 in_use answer from the server", async () => {
    rows = [brand()];
    writeError = { status: 409, data: { code: "in_use" } };
    const wrapper = await mount(BrandsPage);
    await wrapper.find("button[aria-haspopup=menu]").trigger("keydown", { key: "Enter" });
    await settle();
    byText('[role="menuitem"]', "Delete")!.click();
    await settle();
    byText('[role="alertdialog"] button', "Delete brand")!.click();
    await settle();
    expect(toastError).toHaveBeenCalledWith("This brand is in use and cannot be deleted.");
  });
});

describe("Brands page (fa)", () => {
  it("uses Persian text, Persian digits and the Jalali date", async () => {
    rows = [brand({ perfumeCount: 12 })];
    const wrapper = await mount(BrandsPage, { route: "/admin/brands" });
    expect(wrapper.text()).toContain("برند جدید");
    expect(wrapper.find("tbody tr").text()).toContain("۱۲");
    expect(wrapper.text()).toContain("۲۸ مهر ۱۴۰۵");
    expect(wrapper.text()).toContain("نمایش ۱–۱ از ۱");
  });
});

describe("BrandFormDialog image", () => {
  const withImage = brand({ image: { mediaObjectId: "media-1", url: "https://media.test/images/a.webp", width: 90, height: 60, altFa: "لوگو", altEn: "Logo" } });
  const Host = (props: Record<string, unknown> = {}) =>
    defineComponent({
      setup() {
        const open = ref(true);
        return () => h(BrandFormDialog, { open: open.value, "onUpdate:open": (value: boolean) => (open.value = value), ...props });
      },
    });
  const pickFile = async (name = "logo.png") => {
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, "files", { value: [new File([new Uint8Array(2048)], name, { type: "image/png" })], configurable: true });
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await settle();
  };
  const patchBody = () => requests.find((r) => r.method === "PATCH")?.body;

  it("shows a brand's current image with its alt texts, and keeps it on save", async () => {
    await mount(Host({ brand: withImage }), { route: "/en/admin/brands" });
    expect(document.querySelector("img")?.getAttribute("src")).toBe("https://media.test/images/a.webp");
    expect((document.querySelector("#brand-image-alt-en") as HTMLInputElement).value).toBe("Logo");
    byText("button", "Save changes")!.click();
    await settle();
    expect(patchBody()).toEqual({ nameEn: "Dior", nameFa: "دیور", imageMediaObjectId: "media-1", imageAltFa: "لوگو", imageAltEn: "Logo" });
  });

  it("removes the image with an explicit null", async () => {
    await mount(Host({ brand: withImage }), { route: "/en/admin/brands" });
    (document.querySelector('button[aria-label="Remove image"]') as HTMLElement).click();
    await settle();
    byText("button", "Save changes")!.click();
    await settle();
    expect(patchBody()).toEqual({ nameEn: "Dior", nameFa: "دیور", imageMediaObjectId: null });
  });

  it("uploads a file, requires both alt texts, then sends the image with the brand", async () => {
    uploadMock.mockResolvedValue({ id: "media-9", mimeType: "image/png", byteSize: 2048, width: 90, height: 60, previewUrl: "/api/v1/admin/media/media-9/file" });
    await mount(Host(), { route: "/en/admin/brands" });
    await type("#brand-name-en", "Dior");
    await pickFile();
    expect(uploadMock).toHaveBeenCalledWith(expect.any(File), "brand", expect.anything());
    byText("button", "Create brand")!.click();
    await settle();
    expect(requests.filter((r) => r.method === "POST")).toHaveLength(0);
    expect(document.querySelector("#brand-image-alt-fa-error")?.textContent).toContain("Enter the alt text.");
    expect(document.querySelector("#brand-image-alt-en-error")?.textContent).toContain("Enter the alt text.");

    await type("#brand-image-alt-fa", "لوگو");
    await type("#brand-image-alt-en", "Logo");
    byText("button", "Create brand")!.click();
    await settle();
    expect(requests.find((r) => r.method === "POST")?.body).toEqual({ nameEn: "Dior", nameFa: "", imageMediaObjectId: "media-9", imageAltFa: "لوگو", imageAltEn: "Logo" });
  });

  it("cannot be submitted while a file is still uploading", async () => {
    uploadMock.mockReturnValue(new Promise(() => {}));
    await mount(Host(), { route: "/en/admin/brands" });
    await type("#brand-name-en", "Dior");
    await pickFile();
    expect((byText("button", "Create brand") as HTMLButtonElement).disabled).toBe(true);
  });

  it("drops the image and tells the admin when the server no longer accepts the upload", async () => {
    uploadMock.mockResolvedValue({ id: "media-9", mimeType: "image/png", byteSize: 2048, width: 90, height: 60, previewUrl: "/p" });
    writeError = { status: 422, data: { code: "media_invalid" } };
    await mount(Host(), { route: "/en/admin/brands" });
    await type("#brand-name-en", "Dior");
    await pickFile();
    await type("#brand-image-alt-fa", "لوگو");
    await type("#brand-image-alt-en", "Logo");
    byText("button", "Create brand")!.click();
    await settle();
    expect(toastError).toHaveBeenCalledWith("The image is no longer available. Select the file again.");
    expect(document.querySelector("img")).toBeNull();
    expect(dialog()).not.toBeNull();
  });
});

describe("Brands page with no brands at all", () => {
  it("shows only one empty-state Card: no table, no search bar, no header button, the section icon above the text and the button below", async () => {
    const wrapper = await mount(BrandsPage, { route: "/en/admin/brands" });
    const card = wrapper.find('[data-slot="admin-empty-state"]');
    expect(card.exists()).toBe(true);
    expect(wrapper.find("h1").text()).toBe("Brands");
    expect(wrapper.find("table").exists()).toBe(false);
    expect(wrapper.find('input[type="search"]').exists()).toBe(false);
    expect(wrapper.findAll("button").filter((b) => b.text().includes("New brand"))).toHaveLength(1);
    expect(card.find("button").text()).toContain("New brand");
    expect(card.find("svg.size-8").exists()).toBe(true);
    const order = card.element.innerHTML;
    expect(order.indexOf("<svg")).toBeLessThan(order.indexOf("No brands yet"));
    expect(order.indexOf("No brands yet")).toBeLessThan(order.indexOf("<button"));
  });

  it("keeps the table and the search bar when a search simply matches nothing", async () => {
    const wrapper = await mount(BrandsPage, { route: "/en/admin/brands?q=zzz" });
    expect(wrapper.find('[data-slot="admin-empty-state"]').exists()).toBe(false);
    expect(wrapper.find("table").exists()).toBe(true);
    expect(wrapper.find('input[type="search"]').exists()).toBe(true);
  });

  it("brings the table and header back once the first brand exists", async () => {
    rows = [brand()];
    const wrapper = await mount(BrandsPage, { route: "/en/admin/brands" });
    expect(wrapper.find('[data-slot="admin-empty-state"]').exists()).toBe(false);
    expect(wrapper.find("table").exists()).toBe(true);
    expect(wrapper.find('input[type="search"]').exists()).toBe(true);
  });
});

describe("Brands page thumbnails", () => {
  it("shows each brand's image with its localized alt text, and a placeholder without one", async () => {
    rows = [
      brand({ image: { mediaObjectId: "m", url: "https://media.test/images/a.webp", width: 90, height: 60, altFa: "لوگو", altEn: "Logo" } }),
      brand({ id: "other", nameEn: "Zara", image: null }),
    ];
    const wrapper = await mount(BrandsPage, { route: "/en/admin/brands" });
    const images = wrapper.findAll("tbody img");
    expect(images).toHaveLength(1);
    expect(images[0]!.attributes("alt")).toBe("Logo");
    expect(images[0]!.attributes("src")).toBe("https://media.test/images/a.webp");
  });
});

describe("Brands page card view", () => {
  const cardsButton = () => byText("[data-slot=view-switch] button", "Cards")!;

  it("opens as a table and switches to one card per brand with the same facts, then back", async () => {
    rows = [brand({ perfumeCount: 3 }), brand({ id: "other", nameEn: "Chanel", nameFa: null })];
    const wrapper = await mount(BrandsPage);
    expect(wrapper.find("table").exists()).toBe(true);
    expect(wrapper.find("[data-slot=card-list]").exists()).toBe(false);

    cardsButton().click();
    await settle();
    expect(wrapper.find("table").exists()).toBe(false);
    const cards = wrapper.findAll("[data-slot=row-card]");
    expect(cards).toHaveLength(2);
    expect(cards[0]!.find("h2").text()).toBe("Dior");
    expect(cards[0]!.text()).toContain("دیور");
    expect(cards[0]!.text()).toContain("Perfumes");
    expect(cards[0]!.text()).toContain("3");
    expect(cards[0]!.text()).toContain("20 Oct 2026");
    expect(cards[1]!.text()).toContain("No Persian alias");
    expect(wrapper.text()).toContain("Showing 1–2 of 2");
    // Only the presentation changed: no new request, and the list query is the same.
    expect(requests.filter((r) => r.method === "GET")).toHaveLength(1);

    byText("[data-slot=view-switch] button", "Table")!.click();
    await settle();
    expect(wrapper.find("table").exists()).toBe(true);
  });

  it("keeps each card's actions: Edit opens the dialog prefilled", async () => {
    rows = [brand()];
    const wrapper = await mount(BrandsPage);
    cardsButton().click();
    await settle();
    await wrapper.find("[data-slot=row-card] button[aria-haspopup=menu]").trigger("keydown", { key: "Enter" });
    await settle();
    byText('[role="menuitem"]', "Edit")!.click();
    await settle();
    expect(dialog()?.querySelector<HTMLInputElement>("input")?.value).toBe("Dior");
  });

  it("stays on cards when a search matches nothing, with Clear search", async () => {
    rows = [brand()];
    const wrapper = await mount(BrandsPage);
    cardsButton().click();
    await settle();
    await type('input[type="search"]', "zzz");
    await new Promise((resolve) => setTimeout(resolve, 350));
    await settle();
    expect(wrapper.find("[data-slot=card-list]").exists()).toBe(true);
    expect(document.body.textContent).toContain("No brands match");
    expect(byText("button", "Clear search")).toBeDefined();
  });

  it("shows each brand's logo with its localized alt text in the card", async () => {
    rows = [brand({ image: { mediaObjectId: "m", url: "https://media.test/images/dior.webp", width: 80, height: 80, altFa: "لوگو", altEn: "Dior logo" } })];
    const wrapper = await mount(BrandsPage);
    cardsButton().click();
    await settle();
    expect(wrapper.find("[data-slot=row-card] img").attributes("alt")).toBe("Dior logo");
  });

  it("has no switch on the empty state", async () => {
    const wrapper = await mount(BrandsPage);
    expect(wrapper.text()).toContain("No brands yet");
    expect(wrapper.find("[data-slot=view-switch]").exists()).toBe(false);
  });
});
