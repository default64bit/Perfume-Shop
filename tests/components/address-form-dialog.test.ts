import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, ref } from "vue";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { createError, readBody } from "h3";
import AddressFormDialog from "~/components/shop/AddressFormDialog.vue";
import type { AddressResponse } from "~~/shared/schemas/address";
import { provinceName } from "~~/shared/utils/provinces";
import { useSignInDialogStore } from "~/stores/sign-in-dialog";
import { axeViolations } from "./support/axe";

const SAVED: AddressResponse = { id: "0190a000-0000-7000-8000-0000000000a1", label: "Home", province: "tehran", city: "ونک", postalCode: "1234567890", addressText: "خیابان ولیعصر\nپلاک ۱۲", recipientPhone: "+989121112233", isDefault: true, createdAt: "2026-10-01T10:00:00.000Z" };
let onCreate: (body: Record<string, unknown>) => unknown;
let onUpdate: (body: Record<string, unknown>) => unknown;
const creates: Record<string, unknown>[] = [];
const updates: Record<string, unknown>[] = [];

registerEndpoint("/api/v1/auth/session", () => ({ loggedIn: true, user: { givenName: "Sara", familyName: null, isAdmin: false, permissions: [] } }));
registerEndpoint("/api/v1/me/addresses", {
  method: "POST",
  handler: async (event) => {
    const body = (await readBody(event)) as Record<string, unknown>;
    creates.push(body);
    return onCreate(body);
  },
});
registerEndpoint(`/api/v1/me/addresses/${SAVED.id}`, {
  method: "PATCH",
  handler: async (event) => {
    const body = (await readBody(event)) as Record<string, unknown>;
    updates.push(body);
    return onUpdate(body);
  },
});
const fail = (statusCode: number, code: string, extra: Record<string, unknown> = {}) => createError({ statusCode, statusMessage: "x", data: { code, ...extra } });

function setDesktop(matches: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: matches && query.includes("min-width: 1024px"), media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }));
}
const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 20));
  await flushPromises();
};
const mounted: Array<{ unmount: () => void }> = [];
let isOpen: ReturnType<typeof ref<boolean>>;
const savedEvents: AddressResponse[] = [];

async function openDialog(locale: "fa" | "en", options: { address?: AddressResponse | null; desktop?: boolean } = {}) {
  setDesktop(options.desktop ?? true);
  await useNuxtApp().$i18n.setLocale(locale);
  document.documentElement.dir = locale === "fa" ? "rtl" : "ltr";
  isOpen = ref(false);
  const host = defineComponent({
    setup: () => () =>
      h("div", [
        h("button", { id: "opener", type: "button", onClick: () => (isOpen.value = true) }, "Open"),
        h(AddressFormDialog, { open: isOpen.value, address: options.address ?? null, "onUpdate:open": (value: boolean) => (isOpen.value = value), onSaved: (address: AddressResponse) => savedEvents.push(address) }),
      ]),
  });
  const wrapper = await mountSuspended(host, { route: locale === "en" ? "/en/profile/addresses" : "/profile/addresses", attachTo: document.body });
  mounted.push(wrapper);
  const opener = document.getElementById("opener")!;
  opener.focus();
  opener.click();
  await settle();
  return wrapper;
}
const content = () => document.querySelector<HTMLElement>('[data-slot="responsive-dialog"]');
const q = <T extends HTMLElement = HTMLElement>(selector: string) => content()?.querySelector<T>(selector) ?? null;
const field = (name: string) => q<HTMLInputElement | HTMLTextAreaElement>(`[name="${name}"]`)!;
async function type(name: string, value: string) {
  const el = field(name);
  el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  await settle();
}
const provinceInput = () => q<HTMLInputElement>('[data-slot="province-select"] input[role="combobox"]')!;
const options = () => [...document.querySelectorAll<HTMLElement>('[data-slot="province-select-option"]')];
async function searchProvince(text: string) {
  const el = provinceInput();
  el.focus();
  el.value = text;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  await settle();
}
async function pickProvince(key: string) {
  await searchProvince(provinceName(key, "en"));
  const option = options().find((el) => el.dataset.key === key)!;
  option.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  option.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
  option.click();
  await settle();
}
async function blur(name: string) {
  field(name).dispatchEvent(new Event("blur"));
  await settle();
}
async function submit() {
  q<HTMLFormElement>("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  await settle();
}
const errors = () => [...(content()?.querySelectorAll('[data-slot="text-field-error"]') ?? [])].map((el) => el.textContent);
const i18n = () => useNuxtApp().$i18n;
async function fillValid() {
  await pickProvince("tehran");
  await type("city", "Tehran");
  await type("postalCode", "1234567890");
  await type("addressText", "Valiasr St, No. 12");
  await type("recipientPhone", "0912 111 2233");
}

beforeEach(() => {
  creates.length = 0;
  updates.length = 0;
  savedEvents.length = 0;
  useNuxtApp().$queryClient.clear();
  useSignInDialogStore().close();
  onCreate = (body) => ({ ...SAVED, ...body, recipientPhone: "+989121112233", postalCode: "1234567890", isDefault: false });
  onUpdate = (body) => ({ ...SAVED, ...body });
});
afterEach(async () => {
  isOpen.value = false;
  await settle();
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = "";
  document.documentElement.dir = "ltr";
  document.documentElement.classList.remove("dark");
  vi.unstubAllGlobals();
});

describe.each(["en", "fa"] as const)("AddressFormDialog creating (%s)", (locale) => {
  it("shows the six fields in order, with a 3-row address, numeric LTR digits fields and Save address", async () => {
    await openDialog(locale);
    expect(q("h2")!.textContent).toBe(i18n().t("profile.addresses.form.titleNew"));
    expect([...content()!.querySelectorAll("label")].map((label) => label.textContent)).toEqual(
      ["label", "province", "city", "postalCode", "addressText", "recipientPhone"].map((key) => i18n().t(`profile.addresses.form.${key}`)),
    );
    expect(field("addressText").tagName).toBe("TEXTAREA");
    expect(field("addressText").getAttribute("rows")).toBe("3");
    for (const name of ["postalCode", "recipientPhone"]) expect(field(name).getAttribute("dir")).toBe("ltr");
    expect(field("recipientPhone").getAttribute("type")).toBe("tel");
    expect(q('[data-slot="address-save"]')!.textContent!.trim()).toBe(i18n().t("profile.addresses.form.save"));
    expect(Object.values(field("label").value)).toHaveLength(0);
    expect(document.activeElement).toBe(field("label"));
  });

  it("shows the province as a searchable select with the \"Choose a province\" placeholder, empty at first", async () => {
    await openDialog(locale);
    expect(provinceInput().getAttribute("placeholder")).toBe(i18n().t("profile.addresses.form.provincePlaceholder"));
    expect(provinceInput().getAttribute("placeholder")).toBe(locale === "fa" ? "انتخاب استان" : "Choose a province");
    expect(provinceInput().value).toBe("");
  });

  it("finds all three Khorasans by typing «خراسان», in either locale", async () => {
    await openDialog(locale);
    await searchProvince("خراسان");
    expect(options().map((el) => el.dataset.key).sort()).toEqual(["north-khorasan", "razavi-khorasan", "south-khorasan"]);
  });

  it("lists every province sorted in the viewer's language, and says so when nothing matches", async () => {
    await openDialog(locale);
    await searchProvince(" ");
    const shown = options().map((el) => el.textContent!.trim());
    expect(shown).toHaveLength(31);
    const collator = new Intl.Collator(locale);
    expect(shown).toEqual([...shown].sort(collator.compare));
    await searchProvince("zzzz");
    expect(options()).toHaveLength(0);
    expect(document.querySelector('[data-slot="province-select-empty"]')!.textContent).toBe(i18n().t("profile.addresses.form.provinceEmpty"));
  });

  it("moves with the arrow keys and picks with Enter", async () => {
    await openDialog(locale);
    await searchProvince("khor");
    const input = provinceInput();
    for (const key of ["ArrowDown", "ArrowDown", "Enter"]) {
      input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
      await settle();
    }
    expect(input.value).not.toBe("");
    await type("city", "Mashhad");
    await type("postalCode", "1234567890");
    await type("addressText", "Street 1");
    await type("recipientPhone", "0912 111 2233");
    await submit();
    expect(creates).toHaveLength(1);
    expect(["north-khorasan", "razavi-khorasan", "south-khorasan"]).toContain(creates[0]!.province);
  });

  it("is a centered dialog at lg and up", async () => {
    await openDialog(locale, { desktop: true });
    expect(content()!.getAttribute("data-mode")).toBe("dialog");
    expect(q('[data-slot="responsive-dialog-handle"]')).toBeNull();
  });

  it("is a bottom drawer below lg, with the same form", async () => {
    await openDialog(locale, { desktop: false });
    expect(content()!.getAttribute("data-mode")).toBe("drawer");
    expect(q('[data-slot="responsive-dialog-handle"]')).not.toBeNull();
    expect(q('[data-slot="address-save"]')).not.toBeNull();
    expect(field("addressText")).not.toBeNull();
  });

  it("shows no error while typing, and names a field once it is left", async () => {
    await openDialog(locale);
    await type("postalCode", "123");
    expect(errors()).toEqual([]);
    await blur("postalCode");
    expect(errors()).toEqual([i18n().t("profile.addresses.errors.invalidPostalCode")]);
    expect(field("postalCode").getAttribute("aria-invalid")).toBe("true");
    await type("postalCode", "1234567890");
    expect(errors()).toEqual([]);
    await type("recipientPhone", "02112345678");
    await blur("recipientPhone");
    expect(errors()).toEqual([i18n().t("profile.addresses.errors.invalidPhone")]);
  });

  it("on Save with errors names every field, sends nothing and moves focus to the first invalid one", async () => {
    await openDialog(locale);
    await pickProvince("tehran");
    await submit();
    expect(creates).toHaveLength(0);
    expect(errors()).toHaveLength(4); // city, postal code, address, phone
    expect(document.activeElement).toBe(field("city"));
  });

  it("holds the API's limits: required fields, 300 and 30 characters", async () => {
    await openDialog(locale);
    await type("label", "l".repeat(31));
    await type("addressText", "t".repeat(301));
    await submit();
    const text = errors().join("|");
    expect(text).toContain(i18n().t("profile.addresses.errors.tooLong"));
    expect(errors().filter((message) => message === i18n().t("profile.addresses.errors.tooLong"))).toHaveLength(2);
    expect(errors()).toContain(i18n().t("profile.addresses.errors.required"));
    expect(creates).toHaveLength(0);
  });

  it("creates with the cleaned values (Persian digits normalized, no label as null), reports the saved address and closes", async () => {
    await openDialog(locale);
    await pickProvince("tehran");
    await type("city", "ونک");
    await type("postalCode", "۱۲۳۴۵ ۶۷۸۹۰");
    await type("addressText", "خیابان ولیعصر");
    await type("recipientPhone", "۰۹۱۲ ۱۱۱ ۲۲۳۳");
    await submit();
    expect(creates).toEqual([{ label: null, province: "tehran", city: "ونک", postalCode: "1234567890", addressText: "خیابان ولیعصر", recipientPhone: "+989121112233" }]);
    expect(savedEvents).toHaveLength(1);
    expect(savedEvents[0]!.id).toBe(SAVED.id);
    expect(isOpen.value).toBe(false);
  });

  it("shows a busy Save and read-only fields while saving, and does not send twice", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    onCreate = async (body) => {
      await gate;
      return { ...SAVED, ...body };
    };
    await openDialog(locale);
    await fillValid();
    q<HTMLFormElement>("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await settle();
    expect(q("form")!.getAttribute("aria-busy")).toBe("true");
    expect(q('[data-slot="address-save"]')!.getAttribute("aria-busy")).toBe("true");
    expect(field("city").hasAttribute("readonly")).toBe(true);
    q<HTMLFormElement>("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    release();
    await settle();
    expect(creates).toHaveLength(1);
  });

  it("shows the server's verdict under the field it names and clears it when that field is edited", async () => {
    onCreate = () => {
      throw fail(400, "validation_failed", { fieldErrors: { postalCode: ["invalid_postal_code"] } });
    };
    await openDialog(locale);
    await fillValid();
    await submit();
    expect(errors()).toEqual([i18n().t("profile.addresses.errors.invalidPostalCode")]);
    expect(isOpen.value).toBe(true);
    await type("postalCode", "1234567891");
    expect(errors()).toEqual([]);
  });

  it("says so when the user already keeps ten addresses, and turns Save off", async () => {
    onCreate = () => {
      throw fail(409, "address_limit_reached");
    };
    await openDialog(locale);
    await fillValid();
    await submit();
    expect(q('[data-slot="address-form-error"]')!.textContent!.trim()).toBe(i18n().t("profile.addresses.form.limit"));
    expect(q('[data-slot="address-form-error"]')!.getAttribute("role")).toBe("alert");
    expect(q<HTMLButtonElement>('[data-slot="address-save"]')!.disabled).toBe(true);
    expect(isOpen.value).toBe(true);
  });

  it("shows a generic failure inline, keeps what was typed and lets the person try again", async () => {
    onCreate = () => {
      throw fail(500, "internal_error");
    };
    await openDialog(locale);
    await fillValid();
    await submit();
    expect(q('[data-slot="address-form-error"]')!.getAttribute("data-error")).toBe("failed");
    expect(field("city").value).toBe("Tehran");
    onCreate = (body) => ({ ...SAVED, ...body });
    await submit();
    expect(savedEvents).toHaveLength(1);
  });

  it("closes and reopens sign-in with the profile as the intent when the session has ended (401)", async () => {
    onCreate = () => {
      throw fail(401, "unauthenticated");
    };
    await openDialog(locale);
    await fillValid();
    await submit();
    expect(isOpen.value).toBe(false);
    expect(useSignInDialogStore().isOpen).toBe(true);
    expect(useSignInDialogStore().intent).toMatchObject({ kind: "account" });
    expect(savedEvents).toHaveLength(0);
  });

  it("discards what was typed on close, and the next opening is empty", async () => {
    await openDialog(locale);
    await fillValid();
    q('[data-slot="responsive-dialog-close"]')!.click();
    await settle();
    expect(content()).toBeNull();
    expect(creates).toHaveLength(0);
    isOpen.value = true;
    await settle();
    expect(field("city").value).toBe("");
    expect(errors()).toEqual([]);
    expect(document.activeElement === field("label")).toBe(true);
  });
});

describe.each(["en", "fa"] as const)("AddressFormDialog editing (%s)", (locale) => {
  it("is prefilled from the saved address with the digits of the locale and the phone in local form", async () => {
    await openDialog(locale, { address: SAVED });
    expect(q("h2")!.textContent).toBe(i18n().t("profile.addresses.form.titleEdit"));
    expect(field("label").value).toBe("Home");
    expect(provinceInput().value).toBe(locale === "fa" ? "تهران" : "Tehran");
    expect(field("city").value).toBe("ونک");
    expect(field("postalCode").value).toBe(locale === "fa" ? "۱۲۳۴۵۶۷۸۹۰" : "1234567890");
    expect(field("addressText").value).toBe("خیابان ولیعصر\nپلاک ۱۲");
    expect(field("recipientPhone").value).toBe(locale === "fa" ? "۰۹۱۲ ۱۱۱ ۲۲۳۳" : "0912 111 2233");
  });

  it("saves the edit with PATCH, including a cleared label, and reports it", async () => {
    await openDialog(locale, { address: SAVED });
    await type("label", "");
    await type("city", "کرج");
    await submit();
    expect(updates).toEqual([{ label: null, province: "tehran", city: "کرج", postalCode: "1234567890", addressText: "خیابان ولیعصر\nپلاک ۱۲", recipientPhone: "+989121112233" }]);
    expect(creates).toHaveLength(0);
    expect(savedEvents).toHaveLength(1);
    expect(isOpen.value).toBe(false);
  });

  it("explains a vanished address (404) and keeps the dialog open", async () => {
    onUpdate = () => {
      throw fail(404, "address_not_found");
    };
    await openDialog(locale, { address: SAVED });
    await submit();
    expect(q('[data-slot="address-form-error"]')!.getAttribute("data-error")).toBe("missing");
    expect(isOpen.value).toBe(true);
  });
});

describe.each(["ltr", "rtl"] as const)("AddressFormDialog accessibility (%s)", (dir) => {
  const locale = dir === "ltr" ? "en" : "fa";
  it.each([false, true])("has no axe violations in the steps of the form (dark=%s)", async (dark) => {
    document.documentElement.classList.toggle("dark", dark);
    await openDialog(locale);
    expect(await axeViolations(content()!), "empty").toEqual([]);
    await type("postalCode", "123");
    await submit();
    expect(await axeViolations(content()!), "errors").toEqual([]);
    onCreate = () => {
      throw fail(409, "address_limit_reached");
    };
    await fillValid();
    await submit();
    expect(await axeViolations(content()!), "limit").toEqual([]);
  });

  it("has no axe violations when editing", async () => {
    await openDialog(locale, { address: SAVED });
    expect(await axeViolations(content()!)).toEqual([]);
  });
});
