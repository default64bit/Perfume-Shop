import { afterEach, describe, expect, it } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import AdminProvinceSelect from "~/components/admin/AdminProvinceSelect.vue";

const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 20));
  await flushPromises();
};
const mounted: Array<{ unmount: () => void }> = [];
const input = () => document.querySelector<HTMLInputElement>('input[role="combobox"]')!;
const options = () => [...document.querySelectorAll<HTMLElement>('[data-slot="province-select-option"]')];

async function mountSelect(locale: "fa" | "en", modelValue = "") {
  await useNuxtApp().$i18n.setLocale(locale);
  const updates: string[] = [];
  const wrapper = await mountSuspended(AdminProvinceSelect, {
    props: { id: "p", modelValue, placeholder: locale === "fa" ? "انتخاب استان" : "Choose a province", emptyLabel: "none", "onUpdate:modelValue": (value: string) => updates.push(value) },
    attachTo: document.body,
    route: locale === "en" ? "/en" : "/",
  });
  mounted.push(wrapper);
  return updates;
}
async function search(text: string) {
  input().focus();
  input().value = text;
  input().dispatchEvent(new Event("input", { bubbles: true }));
  await settle();
}

afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = "";
});

describe.each(["en", "fa"] as const)("AdminProvinceSelect (%s)", (locale) => {
  it("shows the placeholder when empty and the province name in the admin's language when set", async () => {
    await mountSelect(locale);
    expect(input().getAttribute("placeholder")).toBe(locale === "fa" ? "انتخاب استان" : "Choose a province");
    expect(input().value).toBe("");
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    await mountSelect(locale, "tehran");
    expect(input().value).toBe(locale === "fa" ? "تهران" : "Tehran");
  });

  it("finds all three Khorasans by «خراسان», picks one with the arrow keys and Enter, and emits its key", async () => {
    const updates = await mountSelect(locale);
    await search("خراسان");
    expect(options().map((el) => el.dataset.key).sort()).toEqual(["north-khorasan", "razavi-khorasan", "south-khorasan"]);
    for (const key of ["ArrowDown", "Enter"]) {
      input().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
      await settle();
    }
    expect(updates).toHaveLength(1);
    expect(["north-khorasan", "razavi-khorasan", "south-khorasan"]).toContain(updates[0]);
  });
});
