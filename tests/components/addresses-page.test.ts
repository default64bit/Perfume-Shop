import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { createError, readBody, setResponseStatus } from "h3";
import { toast } from "vue-sonner";
import App from "~/app.vue";
import type { AddressResponse } from "~~/shared/schemas/address";
import { sortAddresses } from "~~/shared/utils/addresses";
import { axeViolations } from "./support/axe";

vi.mock("vue-sonner", async (importOriginal) => ({
  ...(await importOriginal<typeof import("vue-sonner")>()),
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const ID = (n: number) => `0190a000-0000-7000-8000-0000000000a${n}`;
const make = (n: number, overrides: Partial<AddressResponse> = {}): AddressResponse => ({
  id: ID(n),
  label: null,
  province: "tehran",
  city: "Tehran",
  postalCode: "1234567890",
  addressText: `Street ${n}`,
  recipientPhone: "+989121112233",
  isDefault: false,
  createdAt: `2026-10-0${n}T10:00:00.000Z`,
  ...overrides,
});
let store: AddressResponse[];
let listFails: boolean;
let defaultFails: boolean;
let deleteFails: boolean;
const calls: string[] = [];
let postBodies: Record<string, unknown>[];
let patchBodies: Record<string, unknown>[];

registerEndpoint("/api/v1/auth/session", () => ({ loggedIn: true, user: { givenName: "Sara", familyName: null, isAdmin: false, permissions: [] } }));
registerEndpoint("/api/v1/public/site-info", () => ({ hasFaqs: false }));
registerEndpoint("/api/v1/me/addresses", {
  method: "GET",
  handler: () => {
    calls.push("GET list");
    if (listFails) throw createError({ statusCode: 500, statusMessage: "x", data: { code: "internal_error" } });
    return { items: sortAddresses(store) };
  },
});
registerEndpoint("/api/v1/me/addresses", {
  method: "POST",
  handler: async (event) => {
    const body = (await readBody(event)) as Record<string, unknown>;
    postBodies.push(body);
    const created = make(store.length + 4, { ...(body as Partial<AddressResponse>), isDefault: store.length === 0, createdAt: "2026-10-09T10:00:00.000Z" });
    store.push(created);
    setResponseStatus(event, 201);
    return created;
  },
});
for (const n of [1, 2, 3]) {
  registerEndpoint(`/api/v1/me/addresses/${ID(n)}/default`, {
    method: "PUT",
    handler: () => {
      calls.push(`PUT default ${n}`);
      if (defaultFails) throw createError({ statusCode: 500, statusMessage: "x", data: { code: "internal_error" } });
      store = store.map((item) => ({ ...item, isDefault: item.id === ID(n) }));
      return store.find((item) => item.id === ID(n));
    },
  });
  registerEndpoint(`/api/v1/me/addresses/${ID(n)}`, {
    method: "PATCH",
    handler: async (event) => {
      const body = (await readBody(event)) as Partial<AddressResponse>;
      patchBodies.push(body);
      store = store.map((item) => (item.id === ID(n) ? { ...item, ...body } : item));
      return store.find((item) => item.id === ID(n));
    },
  });
  registerEndpoint(`/api/v1/me/addresses/${ID(n)}`, {
    method: "DELETE",
    handler: (event) => {
      calls.push(`DELETE ${n}`);
      if (deleteFails) throw createError({ statusCode: 500, statusMessage: "x", data: { code: "internal_error" } });
      store = store.filter((item) => item.id !== ID(n));
      setResponseStatus(event, 204);
      return null;
    },
  });
}

function setDesktop(matches: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: matches && query.includes("min-width: 1024px"), media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }));
}
const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 40));
  await flushPromises();
};
const mounted: Array<{ unmount: () => void }> = [];
async function openAddresses(locale: "fa" | "en" = "en", desktop = true) {
  setDesktop(desktop);
  await useNuxtApp().$i18n.setLocale(locale);
  const wrapper = await mountSuspended(App, { route: locale === "en" ? "/en/profile/addresses" : "/profile/addresses", attachTo: document.body });
  mounted.push(wrapper);
  await settle();
  return wrapper;
}
type Wrapper = Awaited<ReturnType<typeof openAddresses>>;
const rows = (wrapper: Wrapper) => wrapper.findAll('[data-slot="address-row"]');
const dialog = () => document.querySelector<HTMLElement>('[data-slot="responsive-dialog"]');
// The province select: type to filter, then pick the option.
async function pickTehran() {
  const input = dialog()!.querySelector<HTMLInputElement>('[data-slot="province-select"] input[role="combobox"]')!;
  input.focus();
  input.value = "Tehran";
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await settle();
  const option = document.querySelector<HTMLElement>('[data-slot="province-select-option"][data-key="tehran"]')!;
  option.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  option.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
  option.click();
  await settle();
}
const i18n = () => useNuxtApp().$i18n;

beforeEach(() => {
  useNuxtApp().$queryClient.clear();
  store = [make(1, { label: "Home", isDefault: true, province: "tehran", city: "Vanak", postalCode: "1111111111", addressText: "Valiasr St\nNo. 12" }), make(2, { city: "Karaj", province: "alborz", postalCode: "2222222222" })];
  listFails = false;
  defaultFails = false;
  deleteFails = false;
  calls.length = 0;
  postBodies = [];
  patchBodies = [];
});
afterEach(async () => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});

describe.each(["en", "fa"] as const)("Addresses page (%s)", (locale) => {
  it("shows the heading and helper and the addresses as one radio group, the default first and checked", async () => {
    const wrapper = await openAddresses(locale);
    expect(wrapper.find("h1").text()).toBe(i18n().t("profile.sections.addresses"));
    expect(wrapper.find('[data-slot="profile-helper"]').text()).toBe(i18n().t("profile.helper.addresses"));
    const group = wrapper.find('[role="radiogroup"]');
    expect(group.attributes("aria-label")).toBe(i18n().t("profile.addresses.ariaList"));
    const radios = wrapper.findAll('input[type="radio"]');
    expect(radios).toHaveLength(2);
    expect(new Set(radios.map((radio) => radio.attributes("name"))).size).toBe(1);
    expect(radios.map((radio) => (radio.element as HTMLInputElement).checked)).toEqual([true, false]);
    expect(rows(wrapper).map((row) => row.find('[data-slot="address-title"]').text())).toEqual(["Home", "Karaj"]);
  });

  it("titles a row by its label or else its city, and shows the clamped text, the place line and the phone", async () => {
    const wrapper = await openAddresses(locale);
    const [first, second] = rows(wrapper);
    expect(first!.find('[data-slot="address-title"]').text()).toBe("Home");
    expect(second!.find('[data-slot="address-title"]').text()).toBe("Karaj");
    expect(first!.find('[data-slot="address-text"]').classes()).toContain("line-clamp-2");
    expect(first!.find('[data-slot="address-text"]').text()).toContain("Valiasr St");
    const postal = locale === "fa" ? "۱۱۱۱۱۱۱۱۱۱" : "1111111111";
    expect(first!.find('[data-slot="address-place"]').text()).toBe(`Vanak · ${locale === "fa" ? "تهران" : "Tehran"} · ${postal}`);
    expect(first!.find('[data-slot="address-phone"]').text()).toBe(locale === "fa" ? "۰۹۱۲ ۱۱۱ ۲۲۳۳" : "0912 111 2233");
    expect(first!.find('[data-slot="address-phone"]').attributes("dir")).toBe("ltr");
  });

  it("gives only the default row the Default badge and the filled look", async () => {
    const wrapper = await openAddresses(locale);
    const [first, second] = rows(wrapper);
    expect(first!.find('[data-slot="address-default-badge"]').text()).toBe(i18n().t("profile.addresses.defaultBadge"));
    expect(second!.find('[data-slot="address-default-badge"]').exists()).toBe(false);
    expect(first!.classes()).toContain("bg-shop-soft");
    expect(second!.classes()).toContain("bg-shop-surface");
  });

  it("names each radio by its title and describes it by its body", async () => {
    const wrapper = await openAddresses(locale);
    const radio = wrapper.find('input[type="radio"]');
    const labelledBy = radio.attributes("aria-labelledby")!;
    expect(document.getElementById(labelledBy)?.textContent).toBe("Home");
    expect(document.getElementById(radio.attributes("aria-describedby")!)?.textContent).toContain("Valiasr St");
  });

  it("sets the default from the mark, with a confirming toast, and the list reorders", async () => {
    const wrapper = await openAddresses(locale);
    await wrapper.findAll('input[type="radio"]')[1]!.setValue(true);
    await settle();
    expect(calls).toContain("PUT default 2");
    expect(toast.success).toHaveBeenCalledWith(i18n().t("profile.addresses.defaultSet"));
    expect(rows(wrapper).map((row) => row.find('[data-slot="address-title"]').text())).toEqual(["Karaj", "Home"]);
    expect(wrapper.findAll('[data-slot="address-default-badge"]')).toHaveLength(1);
    expect((wrapper.findAll('input[type="radio"]')[0]!.element as HTMLInputElement).checked).toBe(true);
  });

  it("puts the mark back and toasts an error when the default cannot be changed", async () => {
    defaultFails = true;
    const wrapper = await openAddresses(locale);
    await wrapper.findAll('input[type="radio"]')[1]!.setValue(true);
    await settle();
    expect(toast.error).toHaveBeenCalledWith(i18n().t("profile.addresses.defaultFailed"));
    expect(toast.success).not.toHaveBeenCalled();
    expect(wrapper.findAll('input[type="radio"]').map((radio) => (radio.element as HTMLInputElement).checked)).toEqual([true, false]);
    expect(rows(wrapper).map((row) => row.find('[data-slot="address-title"]').text())).toEqual(["Home", "Karaj"]);
  });

  it("edits an address in the prefilled form and shows the change", async () => {
    const wrapper = await openAddresses(locale);
    await rows(wrapper)[1]!.find('[data-slot="address-edit"]').trigger("click");
    await settle();
    expect(dialog()!.querySelector<HTMLInputElement>('[name="city"]')!.value).toBe("Karaj");
    const city = dialog()!.querySelector<HTMLInputElement>('[name="city"]')!;
    city.value = "Mashhad";
    city.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
    dialog()!.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await settle();
    expect(patchBodies).toHaveLength(1);
    expect(dialog()).toBeNull();
    expect(toast.success).toHaveBeenCalledWith(i18n().t("profile.addresses.saved"));
    expect(rows(wrapper)[1]!.find('[data-slot="address-title"]').text()).toBe("Mashhad");
  });

  it("asks before removing, says past orders keep their details, and Cancel changes nothing", async () => {
    const wrapper = await openAddresses(locale);
    await rows(wrapper)[1]!.find('[data-slot="address-remove"]').trigger("click");
    await settle();
    const confirm = document.querySelector('[role="alertdialog"]')!;
    expect(confirm.textContent).toContain(i18n().t("profile.addresses.removeConfirm.body"));
    [...confirm.querySelectorAll("button")].find((button) => button.textContent!.trim() === i18n().t("profile.addresses.removeConfirm.cancel"))!.click();
    await settle();
    expect(document.querySelector('[role="alertdialog"]')).toBeNull();
    expect(calls.some((call) => call.startsWith("DELETE"))).toBe(false);
    expect(rows(wrapper)).toHaveLength(2);
  });

  it("removes after confirmation, with a toast, and removing the default leaves none", async () => {
    const wrapper = await openAddresses(locale);
    await rows(wrapper)[0]!.find('[data-slot="address-remove"]').trigger("click");
    await settle();
    document.querySelector<HTMLElement>('[data-slot="address-remove-confirm"]')!.click();
    await settle();
    expect(calls).toContain("DELETE 1");
    expect(toast.success).toHaveBeenCalledWith(i18n().t("profile.addresses.removed"));
    expect(rows(wrapper)).toHaveLength(1);
    expect(wrapper.find('[data-slot="address-default-badge"]').exists()).toBe(false);
    expect(wrapper.findAll('input[type="radio"]').some((radio) => (radio.element as HTMLInputElement).checked)).toBe(false);
  });

  it("keeps the row and toasts an error when a removal fails", async () => {
    deleteFails = true;
    const wrapper = await openAddresses(locale);
    await rows(wrapper)[1]!.find('[data-slot="address-remove"]').trigger("click");
    await settle();
    document.querySelector<HTMLElement>('[data-slot="address-remove-confirm"]')!.click();
    await settle();
    expect(toast.error).toHaveBeenCalledWith(i18n().t("profile.addresses.removeFailed"));
    expect(rows(wrapper)).toHaveLength(2);
  });

  it("names the edit and remove buttons by the address they belong to", async () => {
    const wrapper = await openAddresses(locale);
    const row = rows(wrapper)[0]!;
    expect(row.find('[data-slot="address-edit"]').attributes("aria-label")).toBe(i18n().t("profile.addresses.editLabel", { title: "Home" }));
    expect(row.find('[data-slot="address-remove"]').attributes("aria-label")).toBe(i18n().t("profile.addresses.removeLabel", { title: "Home" }));
  });

  it("adds an address from the button below the list", async () => {
    const wrapper = await openAddresses(locale);
    await wrapper.find('[data-slot="address-add"]').trigger("click");
    await settle();
    expect(dialog()!.querySelector("h2")!.textContent).toBe(i18n().t("profile.addresses.form.titleNew"));
    await pickTehran();
    for (const [name, value] of [["city", "Shemiran"], ["postalCode", "3333333333"], ["addressText", "Street 9"], ["recipientPhone", "09121112233"]] as const) {
      const el = dialog()!.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
      el.value = value;
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }
    await settle();
    dialog()!.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await settle();
    expect(postBodies).toHaveLength(1);
    expect(rows(wrapper)).toHaveLength(3);
    expect(toast.success).toHaveBeenCalledWith(i18n().t("profile.addresses.saved"));
  });

  it("has no axe violations", async () => {
    const wrapper = await openAddresses(locale);
    expect(await axeViolations(wrapper.element.parentElement ?? document.body)).toEqual([]);
  });
});

describe("Addresses page states", () => {
  it("shows the empty state with an Add address button that opens the form, and the first address becomes the default", async () => {
    store = [];
    const wrapper = await openAddresses("en");
    expect(wrapper.find('[data-slot="empty-state"]').attributes("data-kind")).toBe("addresses");
    expect(wrapper.find('[role="radiogroup"]').exists()).toBe(false);
    await wrapper.find('[data-slot="address-add"]').trigger("click");
    await settle();
    await pickTehran();
    for (const [name, value] of [["city", "Vanak"], ["postalCode", "3333333333"], ["addressText", "Street 9"], ["recipientPhone", "09121112233"]] as const) {
      const el = dialog()!.querySelector<HTMLInputElement>(`[name="${name}"]`)!;
      el.value = value;
      el.dispatchEvent(new Event("input", { bubbles: true }));
    }
    await settle();
    dialog()!.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await settle();
    expect(wrapper.find('[data-slot="empty-state"]').exists()).toBe(false);
    expect(rows(wrapper)).toHaveLength(1);
    expect(wrapper.find('[data-slot="address-default-badge"]').exists()).toBe(true);
  });

  it("keeps the shell and shows an inline Retry when the list cannot be read, then recovers", async () => {
    listFails = true;
    const wrapper = await openAddresses("en");
    expect(wrapper.find("h1").text()).toBe("Addresses");
    expect(wrapper.find('[data-slot="profile-nav"]').exists()).toBe(true);
    expect(wrapper.find('[data-slot="profile-error"]').exists()).toBe(true);
    expect(wrapper.find('[role="radiogroup"]').exists()).toBe(false);
    listFails = false;
    await wrapper.find('button[data-slot="profile-retry"]').trigger("click");
    await settle();
    expect(wrapper.find('[data-slot="profile-error"]').exists()).toBe(false);
    expect(rows(wrapper)).toHaveLength(2);
  });

  it("has no axe violations in the empty state, in both directions", async () => {
    store = [];
    for (const locale of ["en", "fa"] as const) {
      const wrapper = await openAddresses(locale);
      expect(await axeViolations(wrapper.element.parentElement ?? document.body)).toEqual([]);
      wrapper.unmount();
      mounted.pop();
      document.body.innerHTML = "";
    }
  });

  it("uses a skeleton with decorative markup only", async () => {
    const { default: AddressesSkeleton } = await import("~/components/shop/AddressesSkeleton.vue");
    const wrapper = await mountSuspended(AddressesSkeleton, { attachTo: document.body });
    mounted.push(wrapper);
    expect(wrapper.attributes("aria-hidden")).toBe("true");
    expect(wrapper.find("input, button, a").exists()).toBe(false);
  });
});
