import { afterEach, describe, expect, it } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import AccountForm from "~/components/shop/AccountForm.vue";
import { axeViolations } from "./support/axe";

const unsetAccount = { givenName: null, familyName: null, phone: "+989120000000" };
const savedAccount = { givenName: "Sara", familyName: "Ahmadi", phone: "+989120000000" };

const mounted: Array<{ unmount: () => void }> = [];
async function mountForm(locale: "fa" | "en", props: Record<string, unknown> = {}) {
  await useNuxtApp().$i18n.setLocale(locale);
  document.documentElement.dir = locale === "fa" ? "rtl" : "ltr";
  const wrapper = await mountSuspended(AccountForm, { props: { account: unsetAccount, ...props }, route: locale === "en" ? "/en/profile" : "/profile", attachTo: document.body });
  mounted.push(wrapper);
  await flushPromises();
  return wrapper;
}
afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = "";
  document.documentElement.dir = "ltr";
  document.documentElement.classList.remove("dark");
});

const inputOf = (wrapper: Awaited<ReturnType<typeof mountForm>>, name: string) => wrapper.find(`input[name="${name}"]`);
const save = (wrapper: Awaited<ReturnType<typeof mountForm>>) => wrapper.find('button[data-slot="account-save"]');
async function type(wrapper: Awaited<ReturnType<typeof mountForm>>, name: string, value: string) {
  await inputOf(wrapper, name).setValue(value);
}

describe.each(["en", "fa"] as const)("AccountForm (%s)", (locale) => {
  const L = locale === "en"
    ? { given: "Given name", family: "Family name", phone: "Phone", change: "Change", changeLabel: "Change phone number", save: "Save", required: "This field is required." }
    : { given: "نام", family: "نام خانوادگی", phone: "شماره تلفن", change: "تغییر", changeLabel: "تغییر شماره تلفن", save: "ذخیره", required: "این فیلد الزامی است." };

  it("shows both name fields empty for an unset account, a read-only phone with Change, and Save, and no Telephone field", async () => {
    const wrapper = await mountForm(locale);
    expect(wrapper.findAll("label").map((label) => label.text())).toEqual([L.given, L.family, L.phone]);
    expect((inputOf(wrapper, "givenName").element as HTMLInputElement).value).toBe("");
    expect((inputOf(wrapper, "familyName").element as HTMLInputElement).value).toBe("");
    expect(wrapper.findAll("input")).toHaveLength(3);
    expect(wrapper.text()).not.toMatch(/Telephone|Optional|تلفن اختیاری/);
    expect(inputOf(wrapper, "givenName").attributes("autocomplete")).toBe("given-name");
    expect(inputOf(wrapper, "familyName").attributes("autocomplete")).toBe("family-name");
    expect(save(wrapper).text()).toBe(L.save);
  });

  it("fills the names from a saved account", async () => {
    const wrapper = await mountForm(locale, { account: savedAccount });
    expect((inputOf(wrapper, "givenName").element as HTMLInputElement).value).toBe("Sara");
    expect((inputOf(wrapper, "familyName").element as HTMLInputElement).value).toBe("Ahmadi");
  });

  it("shows the phone read-only, left to right, in local form with the locale's digits", async () => {
    const wrapper = await mountForm(locale);
    const phone = inputOf(wrapper, "phone");
    expect(phone.attributes("readonly")).toBeDefined();
    expect(phone.attributes("dir")).toBe("ltr");
    expect((phone.element as HTMLInputElement).value).toBe(locale === "fa" ? "۰۹۱۲ ۰۰۰ ۰۰۰۰" : "0912 000 0000");
    const change = wrapper.find('button[data-slot="change-phone"]');
    expect(change.text()).toBe(L.change);
    expect(change.attributes("aria-label")).toBe(L.changeLabel);
    expect(change.attributes("type")).toBe("button");
  });

  it("asks the page to open the phone-change dialog from Change, without submitting", async () => {
    const wrapper = await mountForm(locale);
    await wrapper.find('button[data-slot="change-phone"]').trigger("click");
    expect(wrapper.emitted("change-phone")).toHaveLength(1);
    expect(wrapper.emitted("submit")).toBeUndefined();
  });

  it("keeps Save disabled until both names are valid, and again once they equal what is saved", async () => {
    const wrapper = await mountForm(locale);
    expect(save(wrapper).attributes("disabled")).toBeDefined();
    await type(wrapper, "givenName", "Sara");
    expect(save(wrapper).attributes("disabled")).toBeDefined();
    await type(wrapper, "familyName", "Ahmadi");
    expect(save(wrapper).attributes("disabled")).toBeUndefined();

    const saved = await mountForm(locale, { account: savedAccount });
    expect(save(saved).attributes("disabled")).toBeDefined();
    await type(saved, "givenName", "Sarah");
    expect(save(saved).attributes("disabled")).toBeUndefined();
    await type(saved, "givenName", "  Sara ");
    expect(save(saved).attributes("disabled")).toBeDefined();
    await type(saved, "familyName", "");
    expect(save(saved).attributes("disabled")).toBeDefined();
  });

  it("shows no error while typing, then names the field once it is left", async () => {
    const wrapper = await mountForm(locale, { account: savedAccount });
    await type(wrapper, "givenName", "");
    expect(wrapper.find('[data-slot="text-field-error"]').exists()).toBe(false);
    await inputOf(wrapper, "givenName").trigger("blur");
    const error = wrapper.find('[data-slot="text-field-error"]');
    expect(error.text()).toBe(L.required);
    expect(inputOf(wrapper, "givenName").attributes("aria-invalid")).toBe("true");
    expect(inputOf(wrapper, "givenName").attributes("aria-describedby")).toBe(error.attributes("id"));
    expect(inputOf(wrapper, "familyName").attributes("aria-invalid")).toBeUndefined();
    await type(wrapper, "givenName", "Sara");
    expect(wrapper.find('[data-slot="text-field-error"]').exists()).toBe(false);
  });

  it("submits the cleaned names once, from Save or Enter", async () => {
    const wrapper = await mountForm(locale);
    await type(wrapper, "givenName", "  Sara ");
    await type(wrapper, "familyName", "Ahmadi   Nia");
    await wrapper.find("form").trigger("submit");
    expect(wrapper.emitted("submit")).toEqual([[{ givenName: "Sara", familyName: "Ahmadi Nia" }]]);
  });

  it("does not submit an invalid or unchanged form, and reveals the errors instead", async () => {
    const wrapper = await mountForm(locale);
    await type(wrapper, "givenName", "Sara");
    await wrapper.find("form").trigger("submit");
    expect(wrapper.emitted("submit")).toBeUndefined();
    expect(wrapper.find('[data-slot="text-field-error"]').text()).toBe(L.required);
    const saved = await mountForm(locale, { account: savedAccount });
    await saved.find("form").trigger("submit");
    expect(saved.emitted("submit")).toBeUndefined();
  });

  it("shows the server's verdict under the field it names and clears it when that field is edited", async () => {
    const wrapper = await mountForm(locale, { account: savedAccount, serverErrors: { familyName: "too_long" } });
    const error = wrapper.find('[data-slot="text-field-error"]');
    expect(error.text()).toBe(locale === "en" ? "Use at most 50 characters." : "حداکثر ۵۰ نویسه مجاز است.");
    expect(wrapper.findAll('[data-slot="text-field-error"]')).toHaveLength(1);
    await type(wrapper, "familyName", "Ahmadi Nia");
    expect(wrapper.find('[data-slot="text-field-error"]').exists()).toBe(false);
  });

  it("shows a busy Save and makes the names read-only while saving", async () => {
    const wrapper = await mountForm(locale, { account: savedAccount, saving: true });
    expect(wrapper.find("form").attributes("aria-busy")).toBe("true");
    expect(save(wrapper).attributes("aria-busy")).toBe("true");
    expect(save(wrapper).attributes("disabled")).toBeDefined();
    expect(inputOf(wrapper, "givenName").attributes("readonly")).toBeDefined();
  });

  it("takes the refreshed account after a save, but keeps unsaved typing when another refresh arrives", async () => {
    const wrapper = await mountForm(locale, { account: savedAccount });
    await type(wrapper, "givenName", "Sarah");
    // The save came back cleaned: the fields show it and Save is off again.
    await wrapper.setProps({ account: { ...savedAccount, givenName: "Sarah" } });
    expect((inputOf(wrapper, "givenName").element as HTMLInputElement).value).toBe("Sarah");
    expect(save(wrapper).attributes("disabled")).toBeDefined();
    // Typing that is not saved survives an unrelated refresh.
    await type(wrapper, "familyName", "Nia");
    await wrapper.setProps({ account: { ...savedAccount, givenName: "Sarah", familyName: "Ahmadi" } });
    expect((inputOf(wrapper, "familyName").element as HTMLInputElement).value).toBe("Nia");
  });

  it.each([false, true])("has no axe violations (dark=%s), with errors and a busy Save too", async (dark) => {
    document.documentElement.classList.toggle("dark", dark);
    const wrapper = await mountForm(locale, { account: savedAccount, serverErrors: { givenName: "required" } });
    expect(await axeViolations(wrapper.element.parentElement!)).toEqual([]);
    await wrapper.setProps({ saving: true });
    expect(await axeViolations(wrapper.element.parentElement!)).toEqual([]);
  });
});

describe("AccountForm layout", () => {
  it("lays the names out in two columns from md, the phone below them, and Save under the card", async () => {
    const wrapper = await mountForm("en");
    expect(wrapper.find(".grid").classes()).toEqual(expect.arrayContaining(["md:grid-cols-2"]));
    const card = wrapper.find(".bg-shop-surface");
    expect(card.classes()).toEqual(expect.arrayContaining(["border-shop-line", "rounded-shop-panel"]));
    expect(card.element.contains(save(wrapper).element)).toBe(false);
  });

  it("keeps the Change action apart from the left-to-right digits on an RTL page", async () => {
    const wrapper = await mountForm("fa");
    const classes = inputOf(wrapper, "phone").classes().join(" ");
    expect(classes).toContain("data-numeric:rtl:data-has-action:ps-24");
    expect(classes).toContain("data-numeric:rtl:data-has-action:text-right");
  });
});
