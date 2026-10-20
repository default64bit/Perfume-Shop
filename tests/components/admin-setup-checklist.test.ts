import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import { createError, readBody } from "h3";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import AdminSetupChecklist from "~/components/admin/AdminSetupChecklist.vue";

const { toastSuccess, toastError } = vi.hoisted(() => ({ toastSuccess: vi.fn(), toastError: vi.fn() }));
vi.mock("vue-sonner", () => ({ toast: { success: toastSuccess, error: toastError } }));

let permissions: string[] = [];
let met: Record<string, boolean> = {};
let statusFailure = false;
const posts: string[] = [];
registerEndpoint("/api/v1/auth/session", () => ({ loggedIn: true, user: { givenName: "Sara", familyName: null, isAdmin: true, permissions } }));
registerEndpoint("/api/v1/admin/prerequisites", () => {
  if (statusFailure) throw createError({ statusCode: 500, data: { code: "internal-error" } });
  return { record: "products", items: ["brand", "scent-note", "occasion", "bottle-size"].map((key) => ({ key, met: Boolean(met[key]) })) };
});
registerEndpoint("/api/v1/admin/brands", {
  method: "POST",
  handler: async (event) => {
    const body = await readBody(event);
    posts.push("brand");
    met.brand = true; // the next status read sees it
    return { id: "b1", nameEn: body.nameEn, nameFa: body.nameFa || null, perfumeCount: 0, updatedAt: "2026-10-20T00:00:00.000Z", image: null };
  },
});

const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 60));
  await flushPromises();
};
const mounted: { unmount: () => void }[] = [];
async function mount(route = "/en/admin/products") {
  const Host = defineComponent({ render: () => h(AdminSetupChecklist, { record: "products" }) });
  const wrapper = await mountSuspended(Host, { attachTo: document.body, route });
  mounted.push(wrapper);
  await settle();
  return wrapper;
}
const items = (wrapper: Awaited<ReturnType<typeof mount>>) => wrapper.findAll("li");
const buttonIn = (li: ReturnType<ReturnType<typeof items>["at"]>) => li!.find("button, a");
const isPrimary = (element: { classes: () => string[] } | undefined) => element!.classes().some((c) => c === "bg-primary");

beforeEach(() => {
  useNuxtApp().$queryClient.clear();
  permissions = ["view-products", "create-products", "manage-brands", "manage-scent-notes", "manage-occasions", "manage-bottle-sizes"];
  met = {};
  statusFailure = false;
  posts.length = 0;
  toastSuccess.mockReset();
  toastError.mockReset();
});
afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = "";
});

describe("setup checklist (en)", () => {
  it("lists the four prerequisites in order, each unmet with a button, the first one primary", async () => {
    const wrapper = await mount();
    expect(items(wrapper).map((li) => li.text())).toEqual(["Create a brandCreate brand", "Create a scent noteCreate scent note", "Create an occasionCreate occasion", "Enable a bottle sizeOpen bottle sizes"]);
    expect(isPrimary(buttonIn(items(wrapper)[0]))).toBe(true);
    for (const li of items(wrapper).slice(1)) expect(isPrimary(buttonIn(li))).toBe(false);
    expect(wrapper.find("h3").text()).toBe("Before your first product");
  });

  it("ticks met items (no button) and gives the primary style to the first unmet one", async () => {
    met = { brand: true, "bottle-size": true };
    const wrapper = await mount();
    const [brand, note, occasion, size] = items(wrapper);
    expect(brand!.attributes("data-met")).toBe("true");
    expect(brand!.find("button, a").exists()).toBe(false);
    expect(brand!.text()).toContain("Done");
    expect(isPrimary(buttonIn(note))).toBe(true);
    expect(isPrimary(buttonIn(occasion))).toBe(false);
    expect(size!.attributes("data-met")).toBe("true");
  });

  it("opens the create dialog in place, and ticks the item once the record is created", async () => {
    const wrapper = await mount();
    buttonIn(items(wrapper)[0])!.element.click();
    await settle();
    expect(document.querySelector('[role="dialog"]')?.textContent).toContain("New brand");
    const input = document.querySelector<HTMLInputElement>("#brand-name-en")!;
    input.value = "Dior";
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
    [...document.querySelectorAll<HTMLElement>('[role="dialog"] button')].find((b) => b.textContent?.includes("Create brand"))!.click();
    await settle();
    expect(posts).toEqual(["brand"]);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
    expect(items(wrapper)[0]!.attributes("data-met")).toBe("true");
    expect(isPrimary(buttonIn(items(wrapper)[1]))).toBe(true); // the primary moves on
  });

  it("links the bottle-size item to the Bottle sizes page", async () => {
    const wrapper = await mount();
    expect(wrapper.findAll("a").find((a) => a.text().includes("Open bottle sizes"))?.attributes("href")).toBe("/en/admin/bottle-sizes");
  });

  it("shows plain text, never a button, for an item the admin may not create, and never hides it", async () => {
    permissions = ["view-products", "manage-scent-notes"];
    const wrapper = await mount();
    const [brand, note] = items(wrapper);
    expect(brand!.text()).toContain("Create a brand");
    expect(brand!.text()).toContain("Ask an admin who can manage brands to create one.");
    expect(brand!.find("button, a").exists()).toBe(false);
    expect(items(wrapper)).toHaveLength(4);
    // the first item with a button is the first one the admin can act on
    expect(isPrimary(buttonIn(note))).toBe(true);
  });

  it("falls back to a Retry when the status cannot be loaded, and recovers on retry", async () => {
    statusFailure = true;
    const wrapper = await mount();
    expect(wrapper.find('[role="alert"]').text()).toContain("The setup status could not be loaded.");
    expect(wrapper.findAll("li")).toHaveLength(0);
    statusFailure = false;
    await wrapper.findAll("button").find((b) => b.text() === "Retry")!.trigger("click");
    await settle();
    expect(wrapper.findAll("li")).toHaveLength(4);
  });
});

describe("setup checklist (fa)", () => {
  it("uses Persian text and links to the Persian Bottle sizes page", async () => {
    const wrapper = await mount("/admin/products");
    expect(wrapper.find("h3").text()).toBe("پیش از اولین محصول");
    expect(items(wrapper)[0]!.text()).toContain("یک برند بسازید");
    expect(wrapper.findAll("a").find((a) => a.text().includes("باز کردن اندازه‌های بطری"))?.attributes("href")).toBe("/admin/bottle-sizes");
  });
});
