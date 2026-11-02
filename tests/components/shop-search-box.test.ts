import { afterEach, describe, expect, it } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import ShopSearchBox from "~/components/shop/ShopSearchBox.vue";

const mounted: { unmount: () => void }[] = [];
async function mount(props: { q?: string } = {}, route = "/") {
  const wrapper = await mountSuspended(ShopSearchBox, { props, route, attachTo: document.body });
  mounted.push(wrapper);
  await flushPromises();
  return wrapper;
}
const input = (wrapper: Awaited<ReturnType<typeof mount>>) => wrapper.get("input[name='q']");

describe("ShopSearchBox", () => {
  afterEach(async () => {
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    document.body.innerHTML = "";
    await useNuxtApp().$i18n.setLocale("fa");
  });

  it("is a labelled search form that still works as a plain GET to the shop before hydration", async () => {
    const wrapper = await mount({}, "/en");
    const form = wrapper.get("form");
    expect(form.attributes("role")).toBe("search");
    expect(form.attributes("method")).toBe("get");
    expect(form.attributes("action")).toBe("/en/shop");
    expect(form.attributes("aria-label")).toBe("Search the shop");
    expect(input(wrapper).attributes("placeholder")).toBe("Search perfumes, brands, and notes");
    expect(input(wrapper).attributes("type")).toBe("search");
  });

  it("shows the current search text and follows it when the URL changes", async () => {
    const wrapper = await mount({ q: "oud" });
    expect((input(wrapper).element as HTMLInputElement).value).toBe("oud");
    await wrapper.setProps({ q: "rose" });
    expect((input(wrapper).element as HTMLInputElement).value).toBe("rose");
    await wrapper.setProps({ q: undefined });
    expect((input(wrapper).element as HTMLInputElement).value).toBe("");
  });

  it("emits the trimmed text on submit, and an empty text when the box was cleared", async () => {
    const wrapper = await mount({ q: "oud" });
    await input(wrapper).setValue("  rose water  ");
    await wrapper.get("form").trigger("submit");
    await input(wrapper).setValue("");
    await wrapper.get("form").trigger("submit");
    expect(wrapper.emitted("search")).toEqual([["rose water"], [""]]);
  });

  it("offers a clear button only while there is text; it removes the search and keeps focus in the box", async () => {
    const wrapper = await mount();
    expect(wrapper.find("[data-slot='shop-search-clear']").exists()).toBe(false);
    await input(wrapper).setValue("oud");
    const clear = wrapper.get("[data-slot='shop-search-clear']");
    expect(clear.attributes("aria-label")).toBe("پاک کردن متن جستجو");
    await clear.trigger("click");
    expect((input(wrapper).element as HTMLInputElement).value).toBe("");
    expect(wrapper.emitted("search")).toEqual([[""]]);
    expect(document.activeElement).toBe(input(wrapper).element);
  });
});
