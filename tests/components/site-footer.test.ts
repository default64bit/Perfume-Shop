import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import SiteFooter from "~/components/shop/SiteFooter.vue";
import SiteHeader from "~/components/shop/SiteHeader.vue";
import MobileTopBar from "~/components/shop/MobileTopBar.vue";

let siteInfo: unknown = { hasFaqs: false };
let siteInfoStatus = 200;
registerEndpoint("/api/v1/public/site-info", (event) => {
  event.node.res.statusCode = siteInfoStatus;
  return siteInfoStatus === 200 ? siteInfo : { statusCode: siteInfoStatus };
});
registerEndpoint("/api/v1/auth/session", () => ({ loggedIn: false }));

const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 30));
  await flushPromises();
};
const mounted: { unmount: () => void }[] = [];
async function mount(component: object) {
  const wrapper = await mountSuspended(component, { attachTo: document.body });
  mounted.push(wrapper);
  await settle();
  return wrapper;
}

describe("site footer, header and mobile bar", () => {
  beforeEach(() => {
    useNuxtApp().$queryClient.clear();
    siteInfo = { hasFaqs: false };
    siteInfoStatus = 200;
  });
  afterEach(() => {
    mounted.splice(0).forEach((wrapper) => wrapper.unmount());
    document.body.innerHTML = "";
  });

  it("with nothing configured shows no Social or FAQ, but always the Contact link and the two switches", async () => {
    const wrapper = await mount(SiteFooter);
    expect(wrapper.find('a[data-slot="footer-contact"]').attributes("href")).toBe("/contact");
    expect(wrapper.find('[data-slot="footer-social"]').exists()).toBe(false);
    expect(wrapper.find('a[href$="#faq"]').exists()).toBe(false);
    expect(wrapper.findAll('[data-slot="language-switch-trigger"]')).toHaveLength(1);
    expect(wrapper.findAll('[data-slot="appearance-switch"]')).toHaveLength(1);
    expect(wrapper.text()).not.toMatch(/undefined|null|placeholder/i);
  });

  it("shows no Enamad seal when none is configured", async () => {
    const wrapper = await mount(SiteFooter);
    expect(wrapper.find('[data-slot="footer-enamad"]').exists()).toBe(false);
  });

  it("shows the configured Enamad seal under the about text, linked to its verification page with the origin referrer", async () => {
    const config = useRuntimeConfig().public;
    Object.assign(config, { enamadSealId: "8610566", enamadSealCode: "AbC123" });
    try {
      const wrapper = await mount(SiteFooter);
      const link = wrapper.get('a[data-slot="footer-enamad"]');
      expect(link.attributes("href")).toBe("https://trustseal.enamad.ir/?id=8610566&Code=AbC123");
      expect(link.attributes("target")).toBe("_blank");
      expect(link.attributes("referrerpolicy")).toBe("origin");
      const image = link.get("img");
      expect(image.attributes("src")).toBe("https://trustseal.enamad.ir/logo.aspx?id=8610566&Code=AbC123");
      expect(image.attributes("referrerpolicy")).toBe("origin");
      expect(image.attributes("alt")).toBeTruthy();
    } finally {
      Object.assign(config, { enamadSealId: "", enamadSealCode: "" });
    }
  });

  it("with data present shows FAQ, Contact (a link to the page, not a dialog) and Social (safe links)", async () => {
    siteInfo = {
      contact: { phone: "02112345678", email: "hi@shop.test", hours: { fa: "ساعت", en: "9-5" } },
      links: { social: [{ platform: "Instagram", url: "https://instagram.com/shop" }] },
      hasFaqs: true,
    };
    const wrapper = await mount(SiteFooter);
    expect(wrapper.find('a[href$="#faq"]').exists()).toBe(true);

    const contact = wrapper.find('a[data-slot="footer-contact"]');
    expect(contact.attributes("href")).toBe("/contact");
    await contact.trigger("click");
    await settle();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it("orders the visit links Notes, FAQ (only when FAQs exist), Contact", async () => {
    siteInfo = { hasFaqs: true };
    const wrapper = await mount(SiteFooter);
    const links = wrapper.findAll('nav[aria-label="Visit"] a, nav[aria-label="بازدید"] a').map((a) => a.attributes("href"));
    expect(links).toHaveLength(3);
    expect(links[1]).toMatch(/#faq$/);
    expect(links[2]).toBe("/contact");
  });

  it("opens the social popover with noopener links in a new tab", async () => {
    siteInfo = { links: { social: [{ platform: "Instagram", url: "https://instagram.com/shop" }] }, hasFaqs: false };
    const wrapper = await mount(SiteFooter);
    await wrapper.find('[data-slot="footer-social"]').trigger("click");
    await settle();
    const link = document.querySelector('a[href="https://instagram.com/shop"]')!;
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.textContent).toContain("Instagram");
  });

  it("renders without the optional parts when the site-info request fails", async () => {
    siteInfoStatus = 500;
    const wrapper = await mount(SiteFooter);
    expect(wrapper.find("footer").exists()).toBe(true);
    expect(wrapper.find('a[data-slot="footer-contact"]').exists()).toBe(true);
    expect(wrapper.find('a[href$="#faq"]').exists()).toBe(false);
    expect(wrapper.find('[data-slot="appearance-switch"]').exists()).toBe(true);
  });

  it("has no language or theme switch in the header or the mobile top bar", async () => {
    for (const component of [SiteHeader, MobileTopBar]) {
      const wrapper = await mount(component);
      expect(wrapper.find('[data-slot="language-switch-trigger"]').exists()).toBe(false);
      expect(wrapper.find('[data-slot="appearance-switch"]').exists()).toBe(false);
    }
  });

  it("shows the header FAQ item only when FAQ entries exist", async () => {
    let wrapper = await mount(SiteHeader);
    expect(wrapper.find('nav a[href$="#faq"]').exists()).toBe(false);
    wrapper.unmount();
    useNuxtApp().$queryClient.clear();
    siteInfo = { hasFaqs: true };
    wrapper = await mount(SiteHeader);
    expect(wrapper.find('nav a[href$="#faq"]').exists()).toBe(true);
  });
});
