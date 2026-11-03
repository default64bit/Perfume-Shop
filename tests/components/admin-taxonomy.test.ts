import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, ref } from "vue";
import { createError, getQuery, readBody } from "h3";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import OccasionFormDialog from "~/components/admin/OccasionFormDialog.vue";
import ScentNoteFormDialog from "~/components/admin/ScentNoteFormDialog.vue";
import OccasionsPage from "~/pages/admin/occasions.vue";
import ScentNotesPage from "~/pages/admin/scent-notes.vue";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { AdminTaxonomyRow, TaxonomyKind } from "~~/shared/schemas/admin-taxonomy";

const { toastSuccess, toastError, uploadMock } = vi.hoisted(() => ({ toastSuccess: vi.fn(), toastError: vi.fn(), uploadMock: vi.fn() }));
vi.mock("vue-sonner", () => ({ toast: { success: toastSuccess, error: toastError } }));
vi.mock("~/utils/admin-upload", async (importOriginal) => ({ ...(await importOriginal<typeof import("~/utils/admin-upload")>()), adminUploader: { upload: uploadMock } }));

const ID = "0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a51";
const row = (over: Partial<AdminTaxonomyRow> = {}): AdminTaxonomyRow => ({ id: ID, nameEn: "Rose", nameFa: "گل رز", perfumeCount: 0, updatedAt: "2026-10-19T21:00:00.000Z", ...over });

// A tiny in-memory server per record type behind the registered endpoints.
const server: Record<TaxonomyKind, { rows: AdminTaxonomyRow[]; listStatus: number; writeError: { status: number; data: unknown } | null }> = {
  "scent-note": { rows: [], listStatus: 200, writeError: null },
  occasion: { rows: [], listStatus: 200, writeError: null },
};
const requests: { kind: TaxonomyKind; method: string; query?: Record<string, unknown>; body?: unknown }[] = [];
registerEndpoint("/api/v1/auth/session", () => ({ loggedIn: true, user: { givenName: "Sara", familyName: null, isAdmin: true, permissions: ["manage-scent-notes", "manage-occasions"] } }));
for (const [kind, base] of [["scent-note", "/api/v1/admin/scent-notes"], ["occasion", "/api/v1/admin/occasions"]] as const) {
  const state = server[kind];
  registerEndpoint(base, {
    method: "GET",
    handler: (event) => {
      const query = getQuery(event);
      requests.push({ kind, method: "GET", query });
      if (state.listStatus !== 200) throw createError({ statusCode: state.listStatus, data: { code: "internal-error" } });
      const q = String(query.q ?? "").toLowerCase();
      const matching = state.rows.filter((r) => r.nameEn.toLowerCase().includes(q));
      return { items: matching, total: matching.length, page: Number(query.page ?? 1), pageSize: 20 };
    },
  });
  registerEndpoint(base, {
    method: "POST",
    handler: async (event) => {
      const body = await readBody(event);
      requests.push({ kind, method: "POST", body });
      if (state.writeError) throw createError({ statusCode: state.writeError.status, data: state.writeError.data });
      const created = row({ id: "new-id", ...body });
      state.rows.push(created);
      return created;
    },
  });
  registerEndpoint(`${base}/${ID}`, {
    method: "PATCH",
    handler: async (event) => {
      const body = await readBody(event);
      requests.push({ kind, method: "PATCH", body });
      return row(body);
    },
  });
  registerEndpoint(`${base}/${ID}`, {
    method: "DELETE",
    handler: (event) => {
      requests.push({ kind, method: "DELETE" });
      if (state.writeError) throw createError({ statusCode: state.writeError.status, data: state.writeError.data });
      state.rows = [];
      event.node.res.statusCode = 204;
      return null;
    },
  });
}

const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 60));
  await flushPromises();
};
const mounted: { unmount: () => void }[] = [];
// The locale comes from the route prefix (Persian is unprefixed), like in the app.
async function mount(component: object, route: string, props: Record<string, unknown> = {}) {
  const Host = defineComponent({ render: () => h(TooltipProvider, null, { default: () => h(component, props) }) });
  const wrapper = await mountSuspended(Host, { attachTo: document.body, route });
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
  for (const state of Object.values(server)) Object.assign(state, { rows: [], listStatus: 200, writeError: null });
  requests.length = 0;
  toastSuccess.mockReset();
  toastError.mockReset();
  uploadMock.mockReset();
});
afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = "";
});

const kinds = [
  { kind: "scent-note" as const, label: "scent note", plural: "scent notes", Dialog: ScentNoteFormDialog, Page: ScentNotesPage, path: "scent-notes", ns: "Scent notes" },
  { kind: "occasion" as const, label: "occasion", plural: "occasions", Dialog: OccasionFormDialog, Page: OccasionsPage, path: "occasions", ns: "Occasions" },
];

describe.each(kinds)("$label dialog", ({ kind, label, Dialog }) => {
  const Host = (props: Record<string, unknown> = {}, onEvent: (name: string) => void = () => {}) =>
    defineComponent({
      setup() {
        const open = ref(true);
        return () => h(Dialog, { open: open.value, "onUpdate:open": (value: boolean) => (open.value = value), onCreated: () => onEvent("created"), onUpdated: () => onEvent("updated"), ...props });
      },
    });
  const create = () => byText("button", `Create ${label}`)!.click();

  it("creates from trimmed names, closes, toasts, and reports created", async () => {
    const events: string[] = [];
    await mount(Host({}, (name) => events.push(name)), "/en/admin");
    await type(`#${kind}-name-fa`, " گل رز ");
    await type(`#${kind}-name-en`, "  Rose ");
    create();
    await settle();
    expect(requests.find((r) => r.method === "POST")?.body).toEqual({ nameFa: " گل رز ", nameEn: "  Rose " });
    expect(events).toEqual(["created"]);
    expect(toastSuccess).toHaveBeenCalledWith(`${label[0]!.toUpperCase()}${label.slice(1)} created.`);
    expect(dialog()).toBeNull();
  });

  it("asks for both names instead of sending a blank form", async () => {
    await mount(Host(), "/en/admin");
    create();
    await settle();
    expect(requests.filter((r) => r.method === "POST")).toHaveLength(0);
    expect(document.querySelector(`#${kind}-name-fa-error`)?.textContent).toContain("Enter this name.");
    expect(document.querySelector(`#${kind}-name-en-error`)?.textContent).toContain("Enter this name.");
    expect(document.querySelector(`#${kind}-name-en`)?.getAttribute("aria-invalid")).toBe("true");
  });

  it("shows a duplicate English name as a field error and keeps the dialog open", async () => {
    server[kind].writeError = { status: 409, data: { code: "duplicate_name", fieldErrors: { nameEn: ["duplicate_name"] } } };
    await mount(Host(), "/en/admin");
    await type(`#${kind}-name-fa`, "گل");
    await type(`#${kind}-name-en`, "Rose");
    create();
    await settle();
    expect(document.querySelector(`#${kind}-name-en-error`)?.textContent).toContain(`A ${label} with this English name already exists.`);
    expect(dialog()).not.toBeNull();
    expect(toastError).not.toHaveBeenCalled();
  });

  it("toasts when the request fails without a field error", async () => {
    server[kind].writeError = { status: 500, data: { code: "internal-error" } };
    await mount(Host(), "/en/admin");
    await type(`#${kind}-name-fa`, "گل");
    await type(`#${kind}-name-en`, "Rose");
    create();
    await settle();
    expect(toastError).toHaveBeenCalledWith(`The ${label} could not be saved. Try again.`);
    expect(dialog()).not.toBeNull();
  });

  it("edits a record: prefilled, saved with PATCH, reports updated", async () => {
    const events: string[] = [];
    await mount(Host({ record: row() }, (name) => events.push(name)), "/en/admin");
    expect((document.querySelector(`#${kind}-name-en`) as HTMLInputElement).value).toBe("Rose");
    expect((document.querySelector(`#${kind}-name-fa`) as HTMLInputElement).value).toBe("گل رز");
    await type(`#${kind}-name-en`, "Damask Rose");
    byText("button", "Save changes")!.click();
    await settle();
    expect(requests.find((r) => r.method === "PATCH")?.body).toEqual({ nameFa: "گل رز", nameEn: "Damask Rose" });
    expect(events).toEqual(["updated"]);
  });

  it("keeps the Persian field right-to-left and the English field left-to-right", async () => {
    await mount(Host(), "/en/admin");
    expect(document.querySelector(`#${kind}-name-fa`)?.getAttribute("dir")).toBe("rtl");
    expect(document.querySelector(`#${kind}-name-en`)?.getAttribute("dir")).toBe("ltr");
  });
});

describe.each(kinds)("$ns page", ({ kind, label, plural, Page, path, ns }) => {
  const open = async (wrapper: Awaited<ReturnType<typeof mount>>) => {
    await wrapper.find("button[aria-haspopup=menu]").trigger("keydown", { key: "Enter" });
    await settle();
  };

  it("lists records with names, perfume count and the Gregorian updated date (en)", async () => {
    server[kind].rows = [row({ perfumeCount: 3 })];
    const wrapper = await mount(Page, `/en/admin/${path}`);
    expect(wrapper.text()).toContain("Rose");
    expect(wrapper.text()).toContain("گل رز");
    expect(wrapper.text()).toContain("20 Oct 2026");
    expect(wrapper.find("tbody tr").text()).toContain("3");
    expect(wrapper.text()).toContain("Showing 1–1 of 1");
    expect(wrapper.find("h1").text()).toBe(ns);
  });

  it("shows the empty state with a New button that opens the dialog", async () => {
    const wrapper = await mount(Page, `/en/admin/${path}`);
    expect(wrapper.text()).toContain(`No ${plural} yet`);
    byText("button", `New ${label}`)!.click();
    await settle();
    expect(dialog()?.textContent).toContain(`New ${label}`);
  });

  it("shows only one empty-state Card when there are no records: no table, search bar or header button", async () => {
    const wrapper = await mount(Page, `/en/admin/${path}`);
    const card = wrapper.find('[data-slot="admin-empty-state"]');
    expect(card.exists()).toBe(true);
    expect(wrapper.find("h1").text()).toBe(ns);
    expect(wrapper.find("table").exists()).toBe(false);
    expect(wrapper.find('input[type="search"]').exists()).toBe(false);
    expect(wrapper.findAll("button").filter((b) => b.text().includes(`New ${label}`))).toHaveLength(1);
    expect(card.find("svg.size-8").exists()).toBe(true);
    const order = card.element.innerHTML;
    expect(order.indexOf("<svg")).toBeLessThan(order.indexOf(`No ${plural} yet`));
    expect(order.indexOf(`No ${plural} yet`)).toBeLessThan(order.indexOf("<button"));
  });

  it("keeps the table and the search bar when a search simply matches nothing", async () => {
    const wrapper = await mount(Page, `/en/admin/${path}?q=zzz`);
    expect(wrapper.find('[data-slot="admin-empty-state"]').exists()).toBe(false);
    expect(wrapper.find("table").exists()).toBe(true);
    expect(wrapper.find('input[type="search"]').exists()).toBe(true);
  });

  it("sends q and page from the URL and shows 'No ... match' with Clear search", async () => {
    server[kind].rows = [row()];
    await mount(Page, `/en/admin/${path}?q=zzz&page=2`);
    expect(requests.find((r) => r.method === "GET")?.query).toMatchObject({ q: "zzz", page: "2" });
    expect(document.body.textContent).toContain(`No ${plural} match`);
    expect(byText("button", "Clear search")).toBeDefined();
  });

  it("shows an inline alert with Retry when the list cannot be loaded", async () => {
    server[kind].listStatus = 500;
    await mount(Page, `/en/admin/${path}`);
    expect(document.querySelector('[role="alert"]')?.textContent).toContain("could not be loaded.");
    expect(byText("button", "Retry")).toBeDefined();
  });

  it("disables Delete for a record in use, explaining how many perfumes use it", async () => {
    server[kind].rows = [row({ perfumeCount: 3 })];
    const wrapper = await mount(Page, `/en/admin/${path}`);
    await open(wrapper);
    const del = byText('[role="menuitem"]', "Delete")!;
    expect(del.getAttribute("data-disabled")).not.toBeNull();
    expect(del.getAttribute("aria-description")).toBe("In use (3)");
  });

  it("deletes an unreferenced record after confirmation and refreshes the list", async () => {
    server[kind].rows = [row()];
    const wrapper = await mount(Page, `/en/admin/${path}`);
    await open(wrapper);
    byText('[role="menuitem"]', "Delete")!.click();
    await settle();
    expect(document.querySelector('[role="alertdialog"]')?.textContent).toContain("“Rose” will be permanently removed.");
    byText('[role="alertdialog"] button', `Delete ${label}`)!.click();
    await settle();
    expect(requests.some((r) => r.method === "DELETE")).toBe(true);
    expect(toastSuccess).toHaveBeenCalled();
    expect(wrapper.text()).toContain(`No ${plural} yet`);
  });

  it("explains a 409 in_use answer from the server", async () => {
    server[kind].rows = [row()];
    server[kind].writeError = { status: 409, data: { code: "in_use" } };
    const wrapper = await mount(Page, `/en/admin/${path}`);
    await open(wrapper);
    byText('[role="menuitem"]', "Delete")!.click();
    await settle();
    byText('[role="alertdialog"] button', `Delete ${label}`)!.click();
    await settle();
    expect(toastError).toHaveBeenCalledWith(`This ${label} is in use and cannot be deleted.`);
  });

  it("uses Persian digits and the Jalali date (fa)", async () => {
    server[kind].rows = [row({ perfumeCount: 12 })];
    const wrapper = await mount(Page, `/admin/${path}`);
    expect(wrapper.find("tbody tr").text()).toContain("۱۲");
    expect(wrapper.text()).toContain("۲۸ مهر ۱۴۰۵");
    expect(wrapper.text()).toContain("نمایش ۱–۱ از ۱");
  });
});

describe("scent note dialog image", () => {
  const withImage = row({ image: { mediaObjectId: "media-1", url: "https://media.test/images/a.webp", width: 80, height: 80, altFa: "گل", altEn: "Petals" } });
  const Host = (props: Record<string, unknown> = {}) =>
    defineComponent({
      setup() {
        const open = ref(true);
        return () => h(ScentNoteFormDialog, { open: open.value, "onUpdate:open": (value: boolean) => (open.value = value), ...props });
      },
    });
  const pickFile = async () => {
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    Object.defineProperty(input, "files", { value: [new File([new Uint8Array(2048)], "rose.png", { type: "image/png" })], configurable: true });
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await settle();
  };
  const body = (method: string) => requests.find((r) => r.kind === "scent-note" && r.method === method)?.body;

  it("shows the current image and its alt texts, and keeps the image on save", async () => {
    await mount(Host({ record: withImage }), "/en/admin");
    expect(document.querySelector("img")?.getAttribute("src")).toBe("https://media.test/images/a.webp");
    expect((document.querySelector("#scent-note-image-alt-fa") as HTMLInputElement).value).toBe("گل");
    byText("button", "Save changes")!.click();
    await settle();
    expect(body("PATCH")).toEqual({ nameFa: "گل رز", nameEn: "Rose", imageMediaObjectId: "media-1", imageAltFa: "گل", imageAltEn: "Petals" });
  });

  it("removes the image with an explicit null", async () => {
    await mount(Host({ record: withImage }), "/en/admin");
    (document.querySelector('button[aria-label="Remove image"]') as HTMLElement).click();
    await settle();
    byText("button", "Save changes")!.click();
    await settle();
    expect(body("PATCH")).toEqual({ nameFa: "گل رز", nameEn: "Rose", imageMediaObjectId: null });
  });

  it("uploads for the scent-note purpose, requires both alt texts, then sends the image with the note", async () => {
    uploadMock.mockResolvedValue({ id: "media-9", mimeType: "image/png", byteSize: 2048, width: 80, height: 80, previewUrl: "/api/v1/admin/media/media-9/file" });
    await mount(Host(), "/en/admin");
    await type("#scent-note-name-fa", "گل");
    await type("#scent-note-name-en", "Rose");
    await pickFile();
    expect(uploadMock).toHaveBeenCalledWith(expect.any(File), "scent-note", expect.anything());
    byText("button", "Create scent note")!.click();
    await settle();
    expect(requests.filter((r) => r.method === "POST")).toHaveLength(0);
    expect(document.querySelector("#scent-note-image-alt-fa-error")?.textContent).toContain("Enter the alt text.");
    await type("#scent-note-image-alt-fa", "گل");
    await type("#scent-note-image-alt-en", "Petals");
    byText("button", "Create scent note")!.click();
    await settle();
    expect(body("POST")).toEqual({ nameFa: "گل", nameEn: "Rose", imageMediaObjectId: "media-9", imageAltFa: "گل", imageAltEn: "Petals" });
  });

  it("cannot be submitted while a file is still uploading", async () => {
    uploadMock.mockReturnValue(new Promise(() => {}));
    await mount(Host(), "/en/admin");
    await type("#scent-note-name-fa", "گل");
    await type("#scent-note-name-en", "Rose");
    await pickFile();
    expect((byText("button", "Create scent note") as HTMLButtonElement).disabled).toBe(true);
  });

  it("drops the image and tells the admin when the server no longer accepts the upload", async () => {
    uploadMock.mockResolvedValue({ id: "media-9", mimeType: "image/png", byteSize: 2048, width: 80, height: 80, previewUrl: "/p" });
    server["scent-note"].writeError = { status: 422, data: { code: "media_invalid" } };
    await mount(Host(), "/en/admin");
    await type("#scent-note-name-fa", "گل");
    await type("#scent-note-name-en", "Rose");
    await pickFile();
    await type("#scent-note-image-alt-fa", "گل");
    await type("#scent-note-image-alt-en", "Petals");
    byText("button", "Create scent note")!.click();
    await settle();
    expect(toastError).toHaveBeenCalledWith("The image is no longer available. Select the file again.");
    expect(document.querySelector("img")).toBeNull();
  });

  it("has no image field in the occasion dialog", async () => {
    const OccasionHost = defineComponent({ setup: () => () => h(OccasionFormDialog, { open: true }) });
    await mount(OccasionHost, "/en/admin");
    expect(document.querySelector('input[type="file"]')).toBeNull();
    expect(document.querySelector("[data-slot='admin-image-field']")).toBeNull();
  });
});

describe("list thumbnails", () => {
  it("shows each scent note's image with its localized alt text, and a placeholder without one", async () => {
    server["scent-note"].rows = [
      row({ image: { mediaObjectId: "m", url: "https://media.test/images/a.webp", width: 80, height: 80, altFa: "گل", altEn: "Petals" } }),
      row({ id: "other", nameEn: "Oud", image: null }),
    ];
    const wrapper = await mount(ScentNotesPage, "/en/admin/scent-notes");
    const images = wrapper.findAll("tbody img");
    expect(images).toHaveLength(1);
    expect(images[0]!.attributes("alt")).toBe("Petals");
    expect(images[0]!.attributes("src")).toBe("https://media.test/images/a.webp");
  });

  it("has no image column for occasions", async () => {
    server.occasion.rows = [row()];
    const wrapper = await mount(OccasionsPage, "/en/admin/occasions");
    expect(wrapper.findAll("thead th").map((th) => th.text())).not.toContain("Image");
    expect(wrapper.findAll("tbody img")).toHaveLength(0);
  });
});

describe("card view", () => {
  const showCards = async () => {
    byText("[data-slot=view-switch] button", "Cards")!.click();
    await settle();
  };

  it("shows a scent note as a stat card: its English name first in en, the perfume count as the headline, its image", async () => {
    server["scent-note"].rows = [row({ perfumeCount: 4, image: { mediaObjectId: "m", url: "https://media.test/images/a.webp", width: 80, height: 80, altFa: "گل", altEn: "Petals" } })];
    const wrapper = await mount(ScentNotesPage, "/en/admin/scent-notes");
    await showCards();
    const card = wrapper.find("[data-slot=stat-card]");
    expect(card.find("h2").text()).toBe("Rose");
    expect(card.text()).toContain("گل رز");
    expect(card.find("[data-slot=card-metric]").text()).toContain("4");
    expect(card.find("img").attributes("alt")).toBe("Petals");
    expect(card.text()).toContain("20 Oct 2026");
  });

  it("puts the Persian name first and uses Persian digits in fa; an occasion card has no picture", async () => {
    server.occasion.rows = [row({ perfumeCount: 12 })];
    const wrapper = await mount(OccasionsPage, "/admin/occasions");
    byText("[data-slot=view-switch] button", "کارت‌ها")!.click();
    await settle();
    const card = wrapper.find("[data-slot=stat-card]");
    expect(card.find("h2").text()).toBe("گل رز");
    expect(card.find("[data-slot=card-metric]").text()).toContain("۱۲");
    expect(card.find("img").exists()).toBe(false);
  });

  it("keeps Delete disabled from a card for a record in use", async () => {
    server["scent-note"].rows = [row({ perfumeCount: 3 })];
    const wrapper = await mount(ScentNotesPage, "/en/admin/scent-notes");
    await showCards();
    await wrapper.find("[data-slot=stat-card] button[aria-haspopup=menu]").trigger("keydown", { key: "Enter" });
    await settle();
    expect(byText('[role="menuitem"]', "Delete")!.getAttribute("data-disabled")).not.toBeNull();
  });
});
