import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import { createError, getQuery, readBody } from "h3";
import { flushPromises } from "@vue/test-utils";
import { mockNuxtImport, mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import ProductEditor from "~/components/admin/ProductEditor.vue";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { AdminProductDocument } from "~~/shared/schemas/admin-products";

const { navigateToMock, toastSuccess, toastError, uploadMock } = vi.hoisted(() => ({ navigateToMock: vi.fn(), toastSuccess: vi.fn(), toastError: vi.fn(), uploadMock: vi.fn() }));
mockNuxtImport("navigateTo", () => navigateToMock);
vi.mock("vue-sonner", () => ({ toast: { success: toastSuccess, error: toastError } }));
vi.mock("~/utils/admin-upload", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/admin-upload")>()), adminUploader: { upload: uploadMock } }));

const ID = (n: number) => `0190a1b2-0000-7000-8000-${String(n).padStart(12, "0")}`;
const PRODUCT = ID(1);
const document = (over: Partial<AdminProductDocument> = {}): AdminProductDocument => ({
  id: PRODUCT,
  nameFa: "عود سلطانی",
  nameEn: "Sultan Oud",
  descriptionFa: null,
  descriptionEn: "Warm",
  slug: "sultan-oud",
  brandId: ID(2),
  noteIds: [ID(3)],
  occasionIds: [],
  gender: "both",
  temperature: "warm",
  detailRows: [{ labelFa: "ماندگاری", valueFa: "زیاد", labelEn: "Longevity", valueEn: "High" }],
  prices: { [ID(5)]: 1500 },
  images: [{ mediaObjectId: ID(6), altFa: "الف", altEn: "A", previewUrl: "/p", width: 1, height: 1 }],
  primaryMediaObjectId: ID(6),
  status: "draft",
  availability: "available",
  updatedAt: "2026-10-19T21:00:00.000Z",
  brand: { id: ID(2), nameEn: "Tom Ford", nameFa: "تام فورد" },
  notes: [{ id: ID(3), nameEn: "Saffron", nameFa: "زعفران" }],
  occasions: [],
  enabledSizes: [{ id: ID(5), sizeMl: 30 }],
  readiness: { requirements: [], missing: [], ready: false, fieldErrors: {} },
  editableSections: ["basics", "classification", "details"],
  ...over,
});

let permissions: string[] = [];
let stored: AdminProductDocument | null = null;
let getStatus = 200;
let writeError: { status: number; data: unknown } | null = null;
let brandOptions: { id: string; nameEn: string; nameFa: string | null }[] = [];
let noteOptions: { id: string; nameEn: string; nameFa: string | null }[] = [];
const requests: { method: string; url: string; body?: unknown }[] = [];

registerEndpoint("/api/v1/auth/session", () => ({ loggedIn: true, user: { givenName: "Sara", familyName: null, isAdmin: true, permissions } }));
registerEndpoint(`/api/v1/admin/products/${PRODUCT}`, { method: "GET", handler: () => { if (getStatus !== 200) throw createError({ statusCode: getStatus, data: { code: "not_found" } }); return stored; } });
registerEndpoint(`/api/v1/admin/products/${PRODUCT}`, {
  method: "PUT",
  handler: async (event) => {
    const body = await readBody(event);
    requests.push({ method: "PUT", url: event.path.replace(/^\/_/, ""), body });
    if (writeError) throw createError({ statusCode: writeError.status, data: writeError.data });
    stored = document({ ...stored!, ...body, updatedAt: "2026-10-20T08:00:00.000Z" });
    return stored;
  },
});
registerEndpoint("/api/v1/admin/products", {
  method: "POST",
  handler: async (event) => {
    const body = await readBody(event);
    requests.push({ method: "POST", url: event.path.replace(/^\/_/, ""), body });
    if (writeError) throw createError({ statusCode: writeError.status, data: writeError.data });
    return document({ ...body, id: ID(9) });
  },
});
// The lifecycle actions: each moves `stored` to the next status with a new version.
let stateError: { status: number; data: unknown } | null = null;
let versions = 0;
const nextVersion = () => `2026-10-20T10:00:${String((versions += 1)).padStart(2, "0")}.000Z`;
const STATE_TARGET = { publish: "published", archive: "archived", restore: "draft" } as const;
for (const [productId, action] of [PRODUCT, ID(9)].flatMap((productId) => (["publish", "archive", "restore"] as const).map((action) => [productId, action] as const))) {
  registerEndpoint(`/api/v1/admin/products/${productId}/${action}`, {
    method: "POST",
    handler: async (event) => {
      requests.push({ method: "POST", url: event.path.replace(/^\/_/, ""), body: await readBody(event) });
      if (stateError) throw createError({ statusCode: stateError.status, data: stateError.data });
      stored = document({ ...stored!, id: productId, status: STATE_TARGET[action], updatedAt: nextVersion() });
      return stored;
    },
  });
}
registerEndpoint(`/api/v1/admin/products/${PRODUCT}/availability`, {
  method: "POST",
  handler: async (event) => {
    const body = await readBody(event);
    requests.push({ method: "POST", url: event.path.replace(/^\/_/, ""), body });
    if (stateError) throw createError({ statusCode: stateError.status, data: stateError.data });
    stored = document({ ...stored!, availability: body.available ? "available" : "unavailable", updatedAt: nextVersion() });
    return stored;
  },
});
registerEndpoint("/api/v1/admin/options/brands", (event) => {
  const ids = String(getQuery(event).ids ?? "").split(",").filter(Boolean);
  return { items: ids.length ? brandOptions.filter((b) => ids.includes(b.id)) : brandOptions };
});
registerEndpoint("/api/v1/admin/options/scent-notes", (event) => {
  const ids = String(getQuery(event).ids ?? "").split(",").filter(Boolean);
  return { items: ids.length ? noteOptions.filter((b) => ids.includes(b.id)) : noteOptions };
});
registerEndpoint("/api/v1/admin/options/occasions", () => ({ items: [] }));
let sizeOptions: { id: string; sizeMl: number }[] = [];
registerEndpoint("/api/v1/admin/options/bottle-sizes", () => ({ items: sizeOptions }));
registerEndpoint("/api/v1/admin/brands", {
  method: "POST",
  handler: async (event) => {
    const body = await readBody(event);
    const created = { id: ID(20), nameEn: body.nameEn, nameFa: body.nameFa || null };
    brandOptions = [...brandOptions, created];
    return { ...created, perfumeCount: 0, updatedAt: "2026-10-20T00:00:00.000Z", image: null };
  },
});

const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 60));
  await flushPromises();
};
const mounted: { unmount: () => void }[] = [];
async function mount(props: Record<string, unknown> = {}, route = "/en/admin/products/new") {
  const Host = defineComponent({ render: () => h(TooltipProvider, null, { default: () => h(ProductEditor, props) }) });
  const wrapper = await mountSuspended(Host, { attachTo: document_(), route });
  mounted.push(wrapper);
  await settle();
  return wrapper;
}
const document_ = () => globalThis.document.body;
const byText = (selector: string, text: string) => [...globalThis.document.querySelectorAll<HTMLElement>(selector)].find((el) => el.textContent?.includes(text));
async function type(selector: string, value: string) {
  const input = globalThis.document.querySelector<HTMLInputElement>(selector)!;
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await settle();
}
const tab = async (name: string) => {
  const trigger = byText('[role="tab"]', name)!;
  trigger.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  trigger.click();
  await settle();
};
const body = (method: string) => requests.find((r) => r.method === method)?.body as Record<string, unknown> | undefined;

beforeEach(() => {
  useNuxtApp().$queryClient.clear();
  permissions = ["view-products", "create-products", "edit-products", "manage-brands", "manage-scent-notes", "manage-occasions"];
  stored = document();
  getStatus = 200;
  writeError = null;
  stateError = null;
  brandOptions = [{ id: ID(2), nameEn: "Tom Ford", nameFa: "تام فورد" }];
  noteOptions = [{ id: ID(3), nameEn: "Saffron", nameFa: "زعفران" }];
  sizeOptions = [];
  requests.length = 0;
  navigateToMock.mockReset();
  toastSuccess.mockReset();
  toastError.mockReset();
  uploadMock.mockReset();
});
afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  globalThis.document.body.innerHTML = "";
});

describe("new product", () => {
  it("shows the three tabs, the readiness line, and a dot on the tabs that still need work", async () => {
    const wrapper = await mount();
    expect(wrapper.findAll('[role="tab"]').map((t) => t.text())).toEqual(["Basics", "Classification", "Detail rows", "Prices", "Images"]);
    expect(wrapper.text()).toContain("1 of 10 publication requirements met"); // only the optional detail rows are met
    const dots = wrapper.findAll('[role="tab"]').map((t) => t.find('[data-slot="tab-dot"]').exists());
    expect(dots).toEqual([true, true, false, true, true]);
    expect(wrapper.find("h1").text()).toBe("New product");
  });

  it("generates the slug from the English name until the admin edits it", async () => {
    const wrapper = await mount();
    await type("#product-nameEn", "Sultan Oud");
    expect(wrapper.find("#product-slug-hint").text()).toContain("/shop/sultan-oud");
    expect((wrapper.find("#product-slug").element as HTMLInputElement).value).toBe("sultan-oud");
    await type("#product-slug", "my-slug");
    await type("#product-nameEn", "Another Name");
    expect((wrapper.find("#product-slug").element as HTMLInputElement).value).toBe("my-slug");
  });

  it("keeps Persian fields right-to-left and English fields left-to-right", async () => {
    const wrapper = await mount();
    for (const key of ["nameFa", "descriptionFa"]) expect(wrapper.find(`#product-${key}`).attributes("dir")).toBe("rtl");
    for (const key of ["nameEn", "descriptionEn", "slug"]) expect(wrapper.find(`#product-${key}`).attributes("dir")).toBe("ltr");
  });

  it("saves a draft with only a name, then opens the edit page", async () => {
    await mount();
    await type("#product-nameEn", "Sultan Oud");
    byText("button", "Save draft")!.click();
    await settle();
    expect(body("POST")).toMatchObject({ nameFa: null, nameEn: "Sultan Oud", slug: "sultan-oud", brandId: null, noteIds: [], occasionIds: [], gender: null, temperature: null, detailRows: [], prices: {}, images: [] });
    expect(toastSuccess).toHaveBeenCalledWith("Product created.");
    expect(navigateToMock).toHaveBeenCalledWith(`/en/admin/products/${ID(9)}`);
  });

  it("shows 'No brands yet' with a New brand button only for an admin who may manage brands", async () => {
    brandOptions = [];
    const withPermission = await mount();
    await tab("Classification");
    expect(withPermission.text()).toContain("No brands yet.");
    expect(byText("button", "New brand")).toBeDefined();
    mounted.pop()!.unmount();
    globalThis.document.body.innerHTML = "";

    permissions = ["view-products", "create-products"];
    useNuxtApp().$queryClient.clear();
    const without = await mount();
    await tab("Classification");
    expect(without.text()).toContain("No brands yet.");
    expect(byText("button", "New brand")).toBeUndefined();
  });

  it("creates a brand from the picker, selects it, and keeps what was typed", async () => {
    brandOptions = [];
    await mount();
    await type("#product-nameEn", "Keep Me");
    await tab("Classification");
    byText("button", "New brand")!.click();
    await settle();
    await type("#brand-name-en", "Dior");
    byText("button", "Create brand")!.click();
    await settle();
    const chip = byText('button[aria-pressed]', "Dior")!;
    expect(chip.getAttribute("aria-pressed")).toBe("true");
    await tab("Basics");
    expect((globalThis.document.querySelector("#product-nameEn") as HTMLInputElement).value).toBe("Keep Me");
  });

  it("toggles notes, picks gender and temperature, and sends them", async () => {
    await mount();
    await tab("Classification");
    byText("button[aria-pressed]", "Saffron")!.click();
    byText("button[aria-pressed]", "Both")!.click();
    byText("button[aria-pressed]", "Cold")!.click();
    await settle();
    byText("button", "Save draft")!.click();
    await settle();
    expect(body("POST")).toMatchObject({ noteIds: [ID(3)], gender: "both", temperature: "cold" });
  });

  it("adds detail rows with labelled fields, reorders and removes them, and refuses an incomplete row without sending", async () => {
    await mount();
    await tab("Detail rows");
    byText("button", "Add row")!.click();
    byText("button", "Add row")!.click();
    await settle();
    const rows = () => globalThis.document.querySelectorAll('[data-slot="detail-row"]');
    expect(rows()).toHaveLength(2);
    // every field has a visible label above it
    const first = rows()[0]!;
    for (const label of ["Label (Persian)", "Label (English)", "Value (Persian)", "Value (English)"]) expect(first.textContent).toContain(label);
    for (const input of first.querySelectorAll("input")) expect(first.querySelector(`label[for="${input.id}"]`)).not.toBeNull();
    await type(`#${first.querySelector("input")!.id}`, "typed");
    (rows()[1]!.querySelector('button[aria-label="Move up"]') as HTMLElement).click();
    await settle();
    expect((rows()[1]!.querySelector("input") as HTMLInputElement).value).toBe("typed");
    (rows()[1]!.querySelector('button[aria-label="Remove row"]') as HTMLElement).click();
    await settle();
    expect(rows()).toHaveLength(1);

    byText("button", "Save draft")!.click();
    await settle();
    expect(requests).toHaveLength(0);
    expect(globalThis.document.body.textContent).toContain("This field is required.");
    expect(toastError).toHaveBeenCalledWith("Fix the highlighted fields and save again.");
  });

  it("shows a taken slug as a field error from the server and stays on the form", async () => {
    writeError = { status: 409, data: { code: "slug_taken", fieldErrors: { slug: ["slug_taken"] } } };
    await mount();
    await type("#product-nameEn", "Sultan Oud");
    byText("button", "Save draft")!.click();
    await settle();
    expect(globalThis.document.body.textContent).toContain("This slug is already used by another product.");
    expect(navigateToMock).not.toHaveBeenCalled();
  });

  it("is hidden from an admin who cannot create (no Save button, read-only message)", async () => {
    permissions = ["view-products"];
    const wrapper = await mount();
    expect(wrapper.text()).not.toContain("Save draft");
    expect(wrapper.find('[data-slot="read-only"]').exists()).toBe(true);
  });
});

describe("edit product", () => {
  const edit = () => mount({ productId: PRODUCT }, `/en/admin/products/${PRODUCT}`);

  it("loads the document into the form and shows the status, the selected brand and the title", async () => {
    const wrapper = await edit();
    expect(wrapper.find("h1").text()).toBe("Sultan Oud");
    expect(wrapper.text()).toContain("Draft");
    expect((wrapper.find("#product-nameEn").element as HTMLInputElement).value).toBe("Sultan Oud");
    expect((wrapper.find("#product-slug").element as HTMLInputElement).value).toBe("sultan-oud");
    await tab("Classification");
    expect(byText("button[aria-pressed]", "Tom Ford")!.getAttribute("aria-pressed")).toBe("true");
    expect(byText("button[aria-pressed]", "Both")!.getAttribute("aria-pressed")).toBe("true");
  });

  it("saves with the version it loaded, passing prices and images back unchanged", async () => {
    await edit();
    await type("#product-nameEn", "Sultan Oud II");
    byText("button", "Save draft")!.click();
    await settle();
    expect(body("PUT")).toMatchObject({
      nameEn: "Sultan Oud II",
      slug: "sultan-oud",
      expectedUpdatedAt: "2026-10-19T21:00:00.000Z",
      prices: { [ID(5)]: 1500 },
      images: [{ mediaObjectId: ID(6), altFa: "الف", altEn: "A" }],
      primaryMediaObjectId: ID(6),
    });
    expect(toastSuccess).toHaveBeenCalledWith("Product saved.");
    expect(globalThis.document.querySelector("h1")?.textContent).toBe("Sultan Oud II");
  });

  it("uses the new version for the next save", async () => {
    await edit();
    await type("#product-nameEn", "One");
    byText("button", "Save draft")!.click();
    await settle();
    await type("#product-nameEn", "Two");
    byText("button", "Save draft")!.click();
    await settle();
    expect(requests.filter((r) => r.method === "PUT").map((r) => (r.body as { expectedUpdatedAt: string }).expectedUpdatedAt)).toEqual(["2026-10-19T21:00:00.000Z", "2026-10-20T08:00:00.000Z"]);
  });

  it("offers to load the latest version when the perfume changed elsewhere, replacing the form", async () => {
    await edit();
    writeError = { status: 409, data: { code: "stale_version", current: document({ nameEn: "Changed Elsewhere", updatedAt: "2026-10-20T09:00:00.000Z" }) } };
    await type("#product-nameEn", "My Edit");
    byText("button", "Save draft")!.click();
    await settle();
    expect(globalThis.document.querySelector('[data-slot="stale-version"]')?.textContent).toContain("This product was changed elsewhere");
    byText("button", "Load the latest version")!.click();
    await settle();
    expect((globalThis.document.querySelector("#product-nameEn") as HTMLInputElement).value).toBe("Changed Elsewhere");
    expect(globalThis.document.querySelector('[data-slot="stale-version"]')).toBeNull();
  });

  it("is fully read-only for an admin with only view-products: no Save button, every field disabled", async () => {
    permissions = ["view-products"];
    stored = document({ editableSections: [] });
    const wrapper = await edit();
    expect(wrapper.text()).not.toContain("Save draft");
    expect(wrapper.find('[data-slot="read-only"]').exists()).toBe(true);
    expect(wrapper.find("fieldset").attributes("disabled")).toBeDefined();
    await tab("Classification");
    expect(globalThis.document.querySelector("fieldset")!.hasAttribute("disabled")).toBe(true);
    for (const chip of globalThis.document.querySelectorAll<HTMLButtonElement>("button[aria-pressed]")) expect(chip.disabled).toBe(true);
    expect(byText("button", "New brand")).toBeUndefined();
  });

  it("disables only the sections the admin may not edit", async () => {
    stored = document({ editableSections: ["basics"] });
    const wrapper = await edit();
    expect(wrapper.text()).toContain("Save draft");
    expect(wrapper.find("fieldset").attributes("disabled")).toBeUndefined();
    await tab("Detail rows");
    expect(globalThis.document.querySelector('[role="tabpanel"][data-state="active"] fieldset')!.hasAttribute("disabled")).toBe(true);
  });

  it("says 'Product not found' with a link back when the perfume does not exist", async () => {
    getStatus = 404;
    const wrapper = await edit();
    expect(wrapper.text()).toContain("Product not found");
    expect(wrapper.find("a").attributes("href")).toBe("/en/admin/products");
  });

  it("shows an error with Retry when the perfume cannot be loaded", async () => {
    getStatus = 500;
    await edit();
    expect(globalThis.document.body.textContent).toContain("The product could not be loaded.");
    expect(byText("button", "Retry")).toBeDefined();
  });
});

describe("prices tab", () => {
  const SIZE_30 = ID(5);
  const SIZE_50 = ID(7);
  const priced = (over: Partial<AdminProductDocument> = {}) =>
    document({ prices: { [SIZE_30]: 1500 }, enabledSizes: [{ id: SIZE_30, sizeMl: 30 }, { id: SIZE_50, sizeMl: 50 }], editableSections: ["basics", "classification", "details", "prices"], ...over });
  const edit = () => mount({ productId: PRODUCT }, `/en/admin/products/${PRODUCT}`);

  it("shows one stacked field per enabled size, labelled with the size and ending in a Toman addon", async () => {
    stored = priced();
    const wrapper = await edit();
    await tab("Prices");
    const fields = wrapper.findAll('[role="tabpanel"][data-state="active"] input');
    expect(fields.map((f) => f.attributes("id"))).toEqual([`price-${SIZE_30}`, `price-${SIZE_50}`]);
    expect((fields[0]!.element as HTMLInputElement).value).toBe("1,500");
    expect((fields[1]!.element as HTMLInputElement).value).toBe("");
    const panel = globalThis.document.querySelector('[role="tabpanel"][data-state="active"]')!;
    expect(panel.textContent).toContain("30 ml");
    expect(panel.textContent).toContain("50 ml");
    expect(panel.querySelectorAll('[data-slot="input-group-addon"]')).toHaveLength(2);
    expect([...panel.querySelectorAll('[data-slot="input-group-addon"]')].every((a) => a.textContent?.includes("Toman"))).toBe(true);
    expect(fields[0]!.attributes("inputmode")).toBe("numeric");
  });

  it("keeps only digits as the admin types, including Persian digits", async () => {
    stored = priced();
    await edit();
    await tab("Prices");
    await type(`#price-${SIZE_50}`, "۲٬۴۰۰ abc");
    expect((globalThis.document.querySelector(`#price-${SIZE_50}`) as HTMLInputElement).value).toBe("2,400");
  });

  it("sends the prices as whole numbers with the save, leaving an emptied field out", async () => {
    stored = priced();
    await edit();
    await tab("Prices");
    await type(`#price-${SIZE_30}`, "");
    await type(`#price-${SIZE_50}`, "2400000");
    byText("button", "Save draft")!.click();
    await settle();
    expect(body("PUT")).toMatchObject({ prices: { [SIZE_50]: 2400000 } });
    expect((body("PUT")!.prices as Record<string, number>)[SIZE_30]).toBeUndefined();
  });

  it("refuses a zero price before sending, on the Prices tab", async () => {
    stored = priced();
    await edit();
    await tab("Prices");
    await type(`#price-${SIZE_50}`, "0");
    byText("button", "Save draft")!.click();
    await settle();
    expect(requests).toHaveLength(0);
    expect(globalThis.document.body.textContent).toContain("Enter a whole number greater than zero.");
    expect(toastError).toHaveBeenCalledWith("Fix the highlighted fields and save again.");
  });

  it("says so when no bottle size is enabled", async () => {
    stored = priced({ enabledSizes: [], prices: {} });
    await edit();
    await tab("Prices");
    expect(globalThis.document.querySelector('[data-slot="no-sizes"]')?.textContent).toContain("No bottle size is enabled yet.");
  });

  it("is read-only without manage-product-prices", async () => {
    stored = priced({ editableSections: ["basics", "classification", "details"] });
    await edit();
    await tab("Prices");
    expect(globalThis.document.querySelector('[role="tabpanel"][data-state="active"] fieldset')!.hasAttribute("disabled")).toBe(true);
  });

  it("counts the price requirement live: it is met once every enabled size has a price, and the tab's dot goes", async () => {
    stored = priced({ prices: {}, readiness: { requirements: [], missing: [], ready: false, fieldErrors: {} } });
    const wrapper = await edit();
    const dot = () => byText('[role="tab"]', "Prices")!.querySelector('[data-slot="tab-dot"]');
    expect(dot()).not.toBeNull();
    await tab("Prices");
    await type(`#price-${SIZE_30}`, "1000");
    expect(dot()).not.toBeNull();
    await type(`#price-${SIZE_50}`, "2000");
    expect(dot()).toBeNull();
    expect(wrapper.text()).toMatch(/\d of 10 publication requirements met/);
  });

  it("on a new product, offers the enabled sizes to an admin who may manage prices, read-only otherwise", async () => {
    sizeOptions = [{ id: SIZE_30, sizeMl: 30 }];
    permissions = ["view-products", "create-products", "manage-product-prices"];
    await mount();
    await tab("Prices");
    expect(globalThis.document.querySelector(`#price-${SIZE_30}`)).not.toBeNull();
    expect(globalThis.document.querySelector('[role="tabpanel"][data-state="active"] fieldset')!.hasAttribute("disabled")).toBe(false);
    mounted.pop()!.unmount();
    globalThis.document.body.innerHTML = "";

    permissions = ["view-products", "create-products"];
    useNuxtApp().$queryClient.clear();
    await mount();
    await tab("Prices");
    expect(globalThis.document.querySelector('[role="tabpanel"][data-state="active"] fieldset')!.hasAttribute("disabled")).toBe(true);
  });

  it("shows the size with Persian digits in fa", async () => {
    stored = priced();
    await mount({ productId: PRODUCT }, `/admin/products/${PRODUCT}`);
    await tab("قیمت‌ها");
    expect(globalThis.document.querySelector('[role="tabpanel"][data-state="active"]')!.textContent).toContain("۳۰ میلی‌لیتر");
  });
});

describe("images tab", () => {
  const M1 = ID(31);
  const M2 = ID(32);
  const withImages = (over: Partial<AdminProductDocument> = {}) =>
    document({
      images: [
        { mediaObjectId: M1, altFa: "الف", altEn: "First", previewUrl: "https://media.test/images/1.webp", width: 600, height: 800 },
        { mediaObjectId: M2, altFa: "ب", altEn: "Second", previewUrl: "/api/v1/admin/media/32/file", width: 300, height: 300 },
      ],
      primaryMediaObjectId: M1,
      editableSections: ["basics", "classification", "details", "prices", "images"],
      ...over,
    });
  const edit = () => mount({ productId: PRODUCT }, `/en/admin/products/${PRODUCT}`);
  const rows = () => [...globalThis.document.querySelectorAll<HTMLElement>('[data-slot="image-row"]')];
  const media = (id: string) => ({ id, mimeType: "image/png", byteSize: 2048, width: 60, height: 40, previewUrl: `/api/v1/admin/media/${id}/file` });
  const pickFile = async (row: HTMLElement, name = "new.png") => {
    const input = row.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, "files", { value: [new File([new Uint8Array(2048)], name, { type: "image/png" })], configurable: true });
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await settle();
  };

  it("lists the images in order with their previews, alt text side by side, the primary star and the counter", async () => {
    stored = withImages();
    await edit();
    await tab("Images");
    expect(rows()).toHaveLength(2);
    expect(rows()[0]!.querySelector("img")?.getAttribute("src")).toBe("https://media.test/images/1.webp");
    expect(rows()[1]!.querySelector("img")?.getAttribute("src")).toBe("/api/v1/admin/media/32/file");
    expect((rows()[0]!.querySelector('input[id$="-alt-fa"]') as HTMLInputElement).value).toBe("الف");
    expect((rows()[0]!.querySelector('input[id$="-alt-en"]') as HTMLInputElement).value).toBe("First");
    expect(rows()[0]!.querySelector('button[aria-pressed="true"]')?.getAttribute("aria-label")).toBe("Primary image");
    expect(rows()[1]!.querySelector('button[aria-label="Make primary"]')).not.toBeNull();
    expect(globalThis.document.querySelector('[data-slot="image-counter"]')?.textContent).toBe("2 / 10");
  });

  it("saves the images in the order and with the primary the admin chose", async () => {
    stored = withImages();
    await edit();
    await tab("Images");
    (rows()[1]!.querySelector('button[aria-label="Make primary"]') as HTMLElement).click();
    await settle();
    (rows()[1]!.querySelector('button[aria-label="Move earlier"]') as HTMLElement).click();
    await settle();
    byText("button", "Save draft")!.click();
    await settle();
    expect(body("PUT")).toMatchObject({
      images: [{ mediaObjectId: M2, altFa: "ب", altEn: "Second" }, { mediaObjectId: M1, altFa: "الف", altEn: "First" }],
      primaryMediaObjectId: M2,
    });
  });

  it("adds an image: pick a file, it uploads, alt text may stay empty for a draft, and it is sent with the save", async () => {
    stored = withImages({ images: [], primaryMediaObjectId: null });
    await edit();
    await tab("Images");
    expect(globalThis.document.querySelector('[data-slot="no-images"]')).not.toBeNull();
    byText("button", "Add image")!.click();
    await settle();
    uploadMock.mockResolvedValue(media(ID(40)));
    await pickFile(rows()[0]!);
    expect(uploadMock).toHaveBeenCalledWith(expect.any(File), "product", expect.anything());
    expect(rows()[0]!.querySelector("img")?.getAttribute("src")).toBe(`/api/v1/admin/media/${ID(40)}/file`);
    expect(rows()[0]!.textContent).toContain("new.png"); // the file name beside the preview
    expect(globalThis.document.querySelector('[data-slot="image-counter"]')?.textContent).toBe("1 / 10");
    byText("button", "Save draft")!.click();
    await settle();
    expect(body("PUT")).toMatchObject({ images: [{ mediaObjectId: ID(40), altFa: null, altEn: null }], primaryMediaObjectId: null });
  });

  it("drops an image from the list when its Remove is pressed, and moves the primary on", async () => {
    stored = withImages();
    await edit();
    await tab("Images");
    (rows()[0]!.querySelector('button[aria-label="Remove image"]') as HTMLElement).click();
    await settle();
    expect(rows()).toHaveLength(1);
    byText("button", "Save draft")!.click();
    await settle();
    expect(body("PUT")).toMatchObject({ images: [{ mediaObjectId: M2 }], primaryMediaObjectId: null });
  });

  it("removes an empty slot with its own button", async () => {
    stored = withImages({ images: [], primaryMediaObjectId: null });
    await edit();
    await tab("Images");
    byText("button", "Add image")!.click();
    await settle();
    expect(rows()).toHaveLength(1);
    (rows()[0]!.querySelector('button[aria-label="Remove row"]') as HTMLElement).click();
    await settle();
    expect(rows()).toHaveLength(0);
  });

  it("stops adding at ten images", async () => {
    const ten = Array.from({ length: 10 }, (_, i) => ({ mediaObjectId: ID(50 + i), altFa: "ا", altEn: "a", previewUrl: `/p${i}`, width: 1, height: 1 }));
    stored = withImages({ images: ten, primaryMediaObjectId: null });
    await edit();
    await tab("Images");
    expect((byText("button", "Add image") as HTMLButtonElement).disabled).toBe(true);
    expect(globalThis.document.querySelector('[data-slot="image-counter"]')?.textContent).toBe("10 / 10");
  });

  it("holds the save while an upload is still running", async () => {
    stored = withImages({ images: [], primaryMediaObjectId: null });
    await edit();
    await tab("Images");
    byText("button", "Add image")!.click();
    await settle();
    uploadMock.mockReturnValue(new Promise(() => {}));
    await pickFile(rows()[0]!);
    expect((byText("button", "Save draft") as HTMLButtonElement).disabled).toBe(true);
  });

  it("is read-only without manage-product-images: no Add button, every control disabled", async () => {
    stored = withImages({ editableSections: ["basics", "classification", "details", "prices"] });
    await edit();
    await tab("Images");
    expect(globalThis.document.querySelector('[role="tabpanel"][data-state="active"] fieldset')!.hasAttribute("disabled")).toBe(true);
    expect(byText("button", "Add image")).toBeUndefined();
  });

  it("tells the admin when the server no longer accepts an upload, and shows the Images tab", async () => {
    stored = withImages({ images: [], primaryMediaObjectId: null });
    await edit();
    await tab("Images");
    byText("button", "Add image")!.click();
    await settle();
    uploadMock.mockResolvedValue(media(ID(41)));
    await pickFile(rows()[0]!);
    await tab("Basics");
    writeError = { status: 422, data: { code: "media_invalid" } };
    byText("button", "Save draft")!.click();
    await settle();
    expect(toastError).toHaveBeenCalledWith("The image is no longer available. Select the file again.");
    expect(globalThis.document.querySelector('[role="tab"][data-state="active"]')?.textContent).toContain("Images");
  });

  it("counts the image requirement live: a dot until an image has alt text in both languages", async () => {
    stored = withImages({ images: [], primaryMediaObjectId: null });
    await edit();
    const dot = () => byText('[role="tab"]', "Images")!.querySelector('[data-slot="tab-dot"]');
    expect(dot()).not.toBeNull();
    await tab("Images");
    byText("button", "Add image")!.click();
    await settle();
    uploadMock.mockResolvedValue(media(ID(42)));
    await pickFile(rows()[0]!);
    expect(dot()).not.toBeNull(); // picked, but no alt text yet
    await type('input[id$="-alt-fa"]', "ا");
    await type('input[id$="-alt-en"]', "a");
    expect(dot()).toBeNull();
  });

  it("shows the counter with Persian digits in fa", async () => {
    stored = withImages();
    await mount({ productId: PRODUCT }, `/admin/products/${PRODUCT}`);
    await tab("تصاویر");
    expect(globalThis.document.querySelector('[data-slot="image-counter"]')?.textContent).toBe("۲ از ۱۰");
  });
});

describe("product page (fa)", () => {
  it("uses Persian labels, Persian digits and the Persian name as the title", async () => {
    const wrapper = await mount({ productId: PRODUCT }, `/admin/products/${PRODUCT}`);
    expect(wrapper.find("h1").text()).toBe("عود سلطانی");
    expect(wrapper.text()).toContain("ذخیره پیش‌نویس");
    expect(wrapper.text()).toMatch(/[۰-۹]+ از ۱۰ الزام انتشار برقرار است/);
    expect(wrapper.findAll('[role="tab"]').map((t) => t.text())).toEqual(["اطلاعات پایه", "دسته‌بندی", "ردیف‌های جزئیات", "قیمت‌ها", "تصاویر"]);
  });
});

describe("lifecycle actions", () => {
  const LIFECYCLE = ["view-products", "create-products", "edit-products", "publish-products", "archive-products", "manage-product-availability"];
  const button = (text: string) => [...globalThis.document.querySelectorAll<HTMLElement>("button")].find((el) => el.textContent?.trim() === text);
  const lifecycleCalls = () => requests.filter((r) => r.url.endsWith("/publish") || r.url.endsWith("/archive") || r.url.endsWith("/restore") || r.url.endsWith("/availability"));
  const edit = (props: Record<string, unknown> = { productId: PRODUCT }) => mount(props, `/en/admin/products/${PRODUCT}`);

  beforeEach(() => {
    permissions = LIFECYCLE;
  });

  it("offers Save draft, Publish and Archive on a draft, and nothing for another status", async () => {
    await edit();
    expect(["Save draft", "Publish", "Archive"].map((label) => Boolean(button(label)))).toEqual([true, true, true]);
    expect(button("Restore as draft")).toBeUndefined();
    expect(globalThis.document.querySelector('[role="switch"]')).toBeNull();
  });

  it("hides the lifecycle buttons from an admin without their permissions", async () => {
    permissions = ["view-products", "edit-products"];
    await edit();
    expect(["Publish", "Archive", "Restore as draft"].map((label) => button(label))).toEqual([undefined, undefined, undefined]);
    expect(button("Save draft")).toBeDefined();
  });

  it("publishes an unchanged draft with its version and then shows it as published", async () => {
    const wrapper = await edit();
    button("Publish")!.click();
    await settle();
    expect(lifecycleCalls()).toEqual([{ method: "POST", url: `/api/v1/admin/products/${PRODUCT}/publish`, body: { expectedUpdatedAt: "2026-10-19T21:00:00.000Z" } }]);
    expect(requests.some((r) => r.method === "PUT")).toBe(false);
    expect(toastSuccess).toHaveBeenCalledWith("Product published.");
    expect(wrapper.text()).toContain("Published");
    expect(button("Save and keep published")).toBeDefined();
    expect(button("Publish")).toBeUndefined();
    expect(globalThis.document.querySelector('[role="switch"]')).not.toBeNull();
  });

  it("saves unsaved edits first and publishes the version that save returned", async () => {
    await edit();
    await type("#product-nameEn", "Renamed Oud");
    button("Publish")!.click();
    await settle();
    expect(requests.map((r) => `${r.method} ${r.url}`)).toEqual([`PUT /api/v1/admin/products/${PRODUCT}`, `POST /api/v1/admin/products/${PRODUCT}/publish`]);
    expect(requests[1]!.body).toEqual({ expectedUpdatedAt: "2026-10-20T08:00:00.000Z" });
  });

  it("marks the failing tab and keeps the draft when the server refuses to publish", async () => {
    stateError = { status: 422, data: { code: "publication_invalid", missing: ["brand"], fieldErrors: { brandId: ["required"] } } };
    const wrapper = await edit();
    button("Publish")!.click();
    await settle();
    expect(toastError).toHaveBeenCalledWith("This product can't be published yet. Complete the tabs marked with a dot.");
    expect(byText('[role="tab"][data-state="active"]', "Classification")).toBeDefined();
    expect(wrapper.text()).toContain("Draft");
    expect(button("Publish")).toBeDefined();
  });

  it("creates and publishes a new product in one go, then opens its edit page", async () => {
    permissions = LIFECYCLE;
    await mount({}, "/en/admin/products/new");
    await type("#product-nameEn", "Sultan Oud");
    button("Publish")!.click();
    await settle();
    expect(requests.map((r) => `${r.method} ${r.url}`)).toEqual(["POST /api/v1/admin/products", `POST /api/v1/admin/products/${ID(9)}/publish`]);
    expect(navigateToMock).toHaveBeenCalledWith(`/en/admin/products/${ID(9)}`);
  });

  it("keeps the created draft and says so when the new product cannot be published yet", async () => {
    stateError = { status: 422, data: { code: "publication_invalid", missing: ["brand"], fieldErrors: { brandId: ["required"] } } };
    await mount({}, "/en/admin/products/new");
    await type("#product-nameEn", "Sultan Oud");
    button("Publish")!.click();
    await settle();
    expect(toastError).toHaveBeenCalledWith("Saved as a draft, but it can't be published yet. Complete the tabs marked with a dot.");
    expect(navigateToMock).toHaveBeenCalledWith(`/en/admin/products/${ID(9)}`);
  });

  it("archives only after the confirmation, then offers Restore as draft, which returns it to a draft", async () => {
    const wrapper = await edit();
    button("Archive")!.click();
    await settle();
    expect(globalThis.document.querySelector('[role="alertdialog"]')).not.toBeNull();
    expect(lifecycleCalls()).toHaveLength(0);
    (globalThis.document.querySelector('[role="alertdialog"]')!.querySelectorAll("button")[1] as HTMLElement).click();
    await settle();
    expect(lifecycleCalls()[0]).toMatchObject({ url: `/api/v1/admin/products/${PRODUCT}/archive`, body: { expectedUpdatedAt: "2026-10-19T21:00:00.000Z" } });
    expect(wrapper.text()).toContain("Archived");
    expect(button("Archive")).toBeUndefined();
    expect(button("Save changes")).toBeDefined();
    button("Restore as draft")!.click();
    await settle();
    expect(lifecycleCalls()[1]).toMatchObject({ url: `/api/v1/admin/products/${PRODUCT}/restore` });
    expect(wrapper.text()).toContain("Draft");
    expect(toastSuccess).toHaveBeenCalledWith("Product restored as a draft.");
  });

  it("keeps unsaved edits when the product is archived", async () => {
    await edit();
    await type("#product-nameEn", "Typed But Unsaved");
    button("Archive")!.click();
    await settle();
    (globalThis.document.querySelector('[role="alertdialog"]')!.querySelectorAll("button")[1] as HTMLElement).click();
    await settle();
    expect((globalThis.document.querySelector("#product-nameEn") as HTMLInputElement).value).toBe("Typed But Unsaved");
  });

  it("switches availability on a published product", async () => {
    stored = document({ status: "published" });
    await edit();
    (globalThis.document.querySelector('[role="switch"]') as HTMLElement).click();
    await settle();
    expect(lifecycleCalls()).toEqual([{ method: "POST", url: `/api/v1/admin/products/${PRODUCT}/availability`, body: { available: false, expectedUpdatedAt: "2026-10-19T21:00:00.000Z" } }]);
    expect(toastSuccess).toHaveBeenCalledWith("Product marked unavailable.");
    expect(globalThis.document.querySelector('[role="switch"]')!.getAttribute("aria-checked")).toBe("false");
  });

  it("shows the newer-version banner when an action finds the product changed elsewhere", async () => {
    stateError = { status: 409, data: { code: "stale_version", current: document({ nameEn: "Changed Elsewhere", updatedAt: "2026-10-20T09:00:00.000Z" }) } };
    const wrapper = await edit();
    button("Publish")!.click();
    await settle();
    expect(wrapper.find('[data-slot="stale-version"]').exists()).toBe(true);
  });

  it("uses Persian labels for the lifecycle buttons in fa", async () => {
    await mount({ productId: PRODUCT }, `/admin/products/${PRODUCT}`);
    expect(["انتشار", "بایگانی"].map((label) => Boolean(button(label)))).toEqual([true, true]);
  });
});
