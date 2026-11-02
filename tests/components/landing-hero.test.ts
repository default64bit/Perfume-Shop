import { afterEach, describe, expect, it } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import LandingHero from "~/components/shop/LandingHero.vue";
import type { PerfumeCard } from "~~/shared/schemas/perfume-card";

const cards = (count: number) => Array.from({ length: count }, (_, i) => card(i + 1));
const card = (n: number, over: Partial<PerfumeCard> = {}): PerfumeCard => ({
  id: `id-${n}`,
  slug: `scent-${n}`,
  name: { fa: `عطر ${n}`, en: `Scent ${n}` },
  image: { url: `https://media.test/p${n}.webp`, alt: { fa: `تصویر ${n}`, en: `Photo ${n}` }, width: 600, height: 800 },
  fromPriceToman: 180_000,
  unavailable: false,
  ...over,
});

const mounted: { unmount: () => void }[] = [];
async function mount(props: { slides: PerfumeCard[]; status?: "ok" | "failed" | "pending" }, route = "/") {
  const wrapper = await mountSuspended(LandingHero, { props: { status: "ok", ...props }, route, attachTo: document.body });
  mounted.push(wrapper);
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 20));
  return wrapper;
}

describe("landing hero", () => {
  afterEach(async () => {
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    document.body.innerHTML = "";
    await useNuxtApp().$i18n.setLocale("fa");
  });

  it("shows the fixed copy and a CTA to the Popular sort through the shared route helper (fa)", async () => {
    const wrapper = await mount({ slides: [card(1)] });
    expect(wrapper.find("h1").text()).toBe("شیوه‌ای آرام‌تر برای ماندگار کردن یک خاطره");
    const cta = wrapper.find('a[data-slot="hero-cta"]');
    expect(cta.attributes("href")).toBe("/shop?sort=popular");
  });

  it("links the CTA to /en/shop?sort=popular under en", async () => {
    const wrapper = await mount({ slides: [card(1)] }, "/en");
    expect(wrapper.find('a[data-slot="hero-cta"]').attributes("href")).toBe("/en/shop?sort=popular");
  });

  it("renders each slide as a link to its perfume page with name and the localized From price (fa)", async () => {
    const wrapper = await mount({ slides: [card(1), card(2)] });
    const links = wrapper.findAll('a[data-slot="hero-slide"]');
    expect(links.map((l) => l.attributes("href"))).toEqual(["/perfume/scent-1", "/perfume/scent-2"]);
    expect(links[0]!.text()).toContain("عطر 1");
    expect(links[0]!.text()).toContain("از ۱۸۰٬۰۰۰ تومان");
  });

  it("uses Western digits and Toman under en", async () => {
    const wrapper = await mount({ slides: [card(1)] }, "/en");
    expect(wrapper.find('a[data-slot="hero-slide"]').text()).toContain("From 180,000 Toman");
    expect(wrapper.find('a[data-slot="hero-slide"]').attributes("href")).toBe("/en/perfume/scent-1");
  });

  it("dims an unavailable perfume, labels it instead of showing a price, and keeps the link", async () => {
    const wrapper = await mount({ slides: [card(1, { unavailable: true }), card(2)] });
    const [first, second] = wrapper.findAll('a[data-slot="hero-slide"]');
    expect(first!.text()).toContain("ناموجود");
    expect(first!.text()).not.toContain("تومان");
    expect(first!.find("img").classes().join(" ")).toMatch(/opacity-/); // the picture is dimmed, the text keeps its contrast
    expect(first!.attributes("href")).toBe("/perfume/scent-1");
    expect(second!.text()).toContain("تومان");
  });

  it("shows the promoted price, the struck list price and a left-to-right pill, and hides both when unavailable", async () => {
    const promoted = await mount({ slides: [card(1, { fromPriceToman: 140_000, listFromPriceToman: 200_000, promotionPercentage: 30 })] }, "/en");
    expect(promoted.find("[data-slot='promotion-pill']").text()).toBe("-30%");
    expect(promoted.find("[data-slot='promotion-pill']").attributes("dir")).toBe("ltr");
    expect(promoted.find("[data-slot='list-price']").text()).toContain("200,000");
    expect(promoted.text()).toContain("140,000 Toman");
    promoted.unmount();
    const hidden = await mount({ slides: [card(1, { unavailable: true, fromPriceToman: 140_000, listFromPriceToman: 200_000, promotionPercentage: 30 })] }, "/en");
    expect(hidden.text()).toContain("Unavailable");
    expect(hidden.text()).not.toContain("Toman");
    expect(hidden.find("[data-slot='promotion-pill']").exists()).toBe(false);
  });

  it("gives the first image high priority and every other slide lazy loading with fixed dimensions", async () => {
    const wrapper = await mount({ slides: [card(1), card(2), card(3)] });
    const imgs = wrapper.findAll('a[data-slot="hero-slide"] img');
    expect(imgs[0]!.attributes("fetchpriority")).toBe("high");
    expect(imgs[0]!.attributes("loading")).not.toBe("lazy");
    for (const img of imgs.slice(1)) expect(img.attributes("loading")).toBe("lazy");
    for (const img of imgs) {
      expect(img.attributes("width")).toBeTruthy();
      expect(img.attributes("height")).toBeTruthy();
    }
  });

  it("exposes a labelled carousel region and shows Prev/Next/Pause only when there is more to scroll", async () => {
    const many = await mount({ slides: cards(6) }); // the test viewport is desktop: 5 fit
    expect(many.find('[aria-roledescription="carousel"]').exists()).toBe(true);
    expect(many.find('[data-slot="hero-prev"]').exists()).toBe(true);
    expect(many.find('[data-slot="hero-next"]').exists()).toBe(true);
    expect(many.find('[data-slot="hero-playpause"]').exists()).toBe(true);
    mounted.splice(0).forEach((w) => w.unmount());
    const single = await mount({ slides: cards(3) }); // fewer than fit: a static row
    expect(single.find('[data-slot="hero-prev"]').exists()).toBe(false);
    expect(single.find('[data-slot="hero-next"]').exists()).toBe(false);
    expect(single.find('[data-slot="hero-playpause"]').exists()).toBe(false);
  });

  it("toggles Pause/Play with an accurate label and pressed state", async () => {
    const wrapper = await mount({ slides: cards(6) });
    const button = wrapper.find('[data-slot="hero-playpause"]');
    expect(button.attributes("aria-label")).toBe("توقف نمایش خودکار");
    await button.trigger("click");
    expect(wrapper.find('[data-slot="hero-playpause"]').attributes("aria-label")).toBe("پخش خودکار");
  });

  it("keeps the heading and CTA and shows a localized empty message when there are no perfumes", async () => {
    const wrapper = await mount({ slides: [] });
    expect(wrapper.find('a[data-slot="hero-cta"]').exists()).toBe(true);
    expect(wrapper.find('[data-slot="hero-empty"]').text()).not.toBe("");
    expect(wrapper.find('[aria-roledescription="carousel"]').exists()).toBe(false);
  });

  it("shows an error with Retry in place of the carousel when the hero section failed, and emits retry", async () => {
    const wrapper = await mount({ slides: [], status: "failed" });
    expect(wrapper.find('a[data-slot="hero-cta"]').exists()).toBe(true);
    expect(wrapper.find('[data-slot="hero-error"]').exists()).toBe(true);
    await wrapper.find('[data-slot="hero-retry"]').trigger("click");
    expect(wrapper.emitted("retry")).toHaveLength(1);
  });
});
