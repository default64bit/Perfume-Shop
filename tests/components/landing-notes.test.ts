import { afterEach, describe, expect, it } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import LandingNotes from "~/components/shop/LandingNotes.vue";
import type { MenuEntry } from "~~/shared/schemas/catalog-menu";

const note = (id: string, en: string, fa: string, image = false): MenuEntry => ({
  id,
  name: { fa, en },
  ...(image ? { image: { url: `https://media.test/${id}.webp`, alt: { fa: `تصویر ${fa}`, en: `${en} photo` }, width: 200, height: 200 } } : {}),
});

const mounted: { unmount: () => void }[] = [];
async function mount(notes: MenuEntry[], route = "/") {
  const wrapper = await mountSuspended(LandingNotes, { props: { notes }, route, attachTo: document.body });
  mounted.push(wrapper);
  await flushPromises();
  return wrapper;
}

describe("landing Notes section", () => {
  afterEach(async () => {
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    document.body.innerHTML = "";
    await useNuxtApp().$i18n.setLocale("fa");
  });

  it("shows the fixed heading and subline above one link per note to the catalog filtered by that note", async () => {
    const wrapper = await mount([note("n-1", "Lemon", "لیمو"), note("n-2", "Mint", "نعنا")]);
    expect(wrapper.find("h2").text()).toBe("یک نت انتخاب کنید");
    expect(wrapper.find("p").text()).toBe("برداشتی که یک عطر در ذهن می‌گذارد");
    const links = wrapper.findAll("li a");
    expect(links.map((l) => l.attributes("href"))).toEqual(["/shop?note=n-1", "/shop?note=n-2"]);
    expect(links.map((l) => l.findAll("span").at(-1)!.text())).toEqual(["لیمو", "نعنا"]);
    expect(links.map((l) => l.find('[data-slot="note-initial"]').text())).toEqual(["ل", "ن"]);
  });

  it("links under /en with English labels and initials", async () => {
    const wrapper = await mount([note("n-1", "Lemon", "لیمو")], "/en");
    const link = wrapper.find("li a");
    expect(link.attributes("href")).toBe("/en/shop?note=n-1");
    expect(link.findAll("span").at(-1)!.text()).toBe("Lemon");
    expect(link.find('[data-slot="note-initial"]').text()).toBe("L");
    expect(wrapper.find("h2").text()).toBe("Choose a note");
  });

  it("shows the admin image when present and an initial-letter badge otherwise", async () => {
    const wrapper = await mount([note("n-1", "Lemon", "لیمو", true), note("n-2", "Mint", "نعنا")], "/en");
    const [withImage, without] = wrapper.findAll("li a");
    expect(withImage!.find("img").attributes("src")).toContain("n-1.webp");
    expect(withImage!.find("img").attributes("alt")).toBe("Lemon photo");
    expect(withImage!.find('[data-slot="note-initial"]').exists()).toBe(false);
    expect(without!.find("img").exists()).toBe(false);
    expect(without!.find('[data-slot="note-initial"]').text()).toBe("M");
  });

  it("has no persistent selected state and wraps without horizontal scrolling", async () => {
    const wrapper = await mount([note("n-1", "Lemon", "لیمو")]);
    expect(wrapper.html()).not.toMatch(/aria-pressed|aria-current|aria-selected/);
    const list = wrapper.find("ul");
    expect(list.classes()).toEqual(expect.arrayContaining(["flex-wrap", "justify-center"]));
    expect(list.classes().join(" ")).not.toMatch(/overflow-x/);
  });

  it("renders nothing at all (no heading, no spacing) when there are no notes", async () => {
    const wrapper = await mount([]);
    expect(wrapper.find("section").exists()).toBe(false);
    expect(wrapper.find("h2").exists()).toBe(false);
    expect(wrapper.text()).toBe("");
  });
});
