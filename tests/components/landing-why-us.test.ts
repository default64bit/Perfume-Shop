import { afterEach, describe, expect, it } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import LandingWhyUs from "~/components/shop/LandingWhyUs.vue";

const mounted: { unmount: () => void }[] = [];
async function mount(route = "/") {
  const wrapper = await mountSuspended(LandingWhyUs, { attachTo: document.body, route });
  mounted.push(wrapper);
  await flushPromises();
  return wrapper;
}

describe("landing Why us section (Arches)", () => {
  afterEach(async () => {
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    document.body.innerHTML = "";
    await useNuxtApp().$i18n.setLocale("fa");
  });

  it("shows the heading above exactly three numbered points in Persian by default", async () => {
    const wrapper = await mount();
    expect(wrapper.find("h2").text()).toBe("برای انتخابی آرام ساخته شده");
    const points = wrapper.findAll("li");
    expect(points).toHaveLength(3);
    expect(points[0]!.find("h3").text()).toBe("هر اندازه‌ای");
    expect(points.map((p) => p.find('[data-slot="why-us-badge"]').text())).toEqual(["۱", "۲", "۳"]);
  });

  it("shows the English copy and Western digits under en", async () => {
    const wrapper = await mount("/en");
    expect(wrapper.find("h2").text()).toBe("Made to be chosen slowly");
    expect(wrapper.findAll("h3").map((h) => h.text())).toEqual(["Every size", "Start from a note", "An order you can follow"]);
    expect(wrapper.findAll('[data-slot="why-us-badge"]').map((b) => b.text())).toEqual(["1", "2", "3"]);
  });

  it("uses no icons and hides the decorative badges from assistive tech", async () => {
    const wrapper = await mount();
    expect(wrapper.find("svg").exists()).toBe(false);
    for (const badge of wrapper.findAll('[data-slot="why-us-badge"]')) expect(badge.attributes("aria-hidden")).toBe("true");
  });

  it("offsets only the middle panel and only from md up (single column on mobile)", async () => {
    const wrapper = await mount();
    const [first, middle, last] = wrapper.findAll("li").map((li) => li.classes());
    expect(middle).toContain("md:mt-14");
    expect(first).not.toContain("md:mt-14");
    expect(last).not.toContain("md:mt-14");
  });

  it("keeps every motion class behind motion-safe so reduced motion disables hover lift and fade-up", async () => {
    const wrapper = await mount();
    const classes = [wrapper.element, ...wrapper.element.querySelectorAll("*")].flatMap((el) => [...el.classList]);
    const motion = classes.filter((c) => /(^|:)(transition|duration|ease|translate|-translate|animate)/.test(c) && !c.startsWith("md:mt"));
    expect(motion.length).toBeGreaterThan(0);
    for (const c of motion) expect(c, c).toMatch(/^motion-safe:/);
  });
});
