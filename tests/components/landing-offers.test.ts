import { afterEach, describe, expect, it } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import LandingOffers from "~/components/shop/LandingOffers.vue";
import type { Offer } from "~~/shared/schemas/landing";
import { axeViolations } from "./support/axe";

const offer = (n: number, over: Partial<Offer> = {}): Offer => ({ id: `0000000${n}-0000-4000-8000-000000000000`, title: { fa: `پیشنهاد ${n}`, en: `Offer ${n}` }, subtitle: null, percentage: 10 + n, image: null, ...over });
const mounted: { unmount: () => void }[] = [];
async function mount(ticker: Offer[], banners: Offer[]) {
  const wrapper = await mountSuspended(LandingOffers, { props: { ticker, banners }, attachTo: document.body });
  mounted.push(wrapper);
  await flushPromises();
  return wrapper;
}

describe("landing Offers", () => {
  afterEach(() => {
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    document.body.innerHTML = "";
  });

  it("links every ticker item to the shop filtered to its Promotion, hides the duplicate loop and offers Pause", async () => {
    const wrapper = await mount([offer(1), offer(2)], []);
    const links = wrapper.findAll('[data-slot="offers-ticker"] a');
    expect(links).toHaveLength(4);
    expect(links[0]!.attributes("href")).toContain(`/shop?promotion=${offer(1).id}`);
    const hidden = wrapper.findAll('[data-slot="offers-ticker"] ul[aria-hidden="true"]');
    expect(hidden).toHaveLength(1);
    expect(wrapper.find('[data-slot="offers-ticker-playpause"]').attributes("aria-pressed")).toBe("false");
    await wrapper.get('[data-slot="offers-ticker-playpause"]').trigger("click");
    expect(wrapper.find('[data-slot="offers-ticker-playpause"]').attributes("aria-pressed")).toBe("true");
    expect(wrapper.find('[data-slot="offers-banners"]').exists()).toBe(false);
  });

  it("renders only the banners when the ticker is empty, with a panel per Promotion and a no-image percentage panel", async () => {
    const wrapper = await mount([], [offer(1, { subtitle: { fa: "زیر", en: "Sub" } }), offer(2), offer(3)]);
    expect(wrapper.find('[data-slot="offers-ticker"]').exists()).toBe(false);
    const panels = wrapper.findAll('[data-slot="offers-banner"]');
    expect(panels).toHaveLength(3);
    expect(panels[0]!.text()).toContain("۱۱٪");
    expect(panels[0]!.text()).toContain("پیشنهاد 1");
    expect(panels[0]!.text()).toContain("زیر");
    expect(panels[0]!.find("img").exists()).toBe(false);
    // More banners than panels in view: Previous, Next and autoplay Pause appear.
    expect(wrapper.find('[data-slot="offers-prev"]').exists()).toBe(true);
    expect(wrapper.find('[data-slot="offers-next"]').exists()).toBe(true);
  });

  it("puts a lazy fixed-size image under the text when the Promotion has one", async () => {
    const image = { url: "https://media.test/o.webp", width: 800, height: 400, alt: { fa: "تصویر", en: "Photo" } };
    const wrapper = await mount([], [offer(1, { image })]);
    const img = wrapper.get('[data-slot="offers-banner"] img');
    expect(img.attributes("loading")).toBe("lazy");
    expect(img.attributes("width")).toBe("800");
    expect(img.attributes("height")).toBe("400");
    expect(wrapper.find('[data-slot="offers-prev"]').exists()).toBe(false);
  });

  it("has no axe violations", async () => {
    const wrapper = await mount([offer(1), offer(2)], [offer(1), offer(2), offer(3)]);
    expect(await axeViolations(wrapper.element as HTMLElement)).toEqual([]);
  });
});
