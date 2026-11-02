import { afterEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import App from "~/app.vue";
import ProfileSection from "~/components/shop/ProfileSection.vue";
import { axeViolations } from "./support/axe";

registerEndpoint("/api/v1/auth/session", () => ({ loggedIn: true, user: { givenName: "Sara", familyName: null, isAdmin: false, permissions: [] } }));
registerEndpoint("/api/v1/public/site-info", () => ({ hasFaqs: false }));

function setDesktop(matches: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: matches && query.includes("min-width: 1024px"),
    media: query,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
    dispatchEvent: () => false,
  }));
}

const mounted: Array<{ unmount: () => void }> = [];
const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 30));
  await flushPromises();
};
async function openProfile(locale: "fa" | "en", path: string, desktop: boolean) {
  setDesktop(desktop);
  await useNuxtApp().$i18n.setLocale(locale);
  const wrapper = await mountSuspended(App, { route: locale === "en" ? `/en${path}` : path, attachTo: document.body });
  mounted.push(wrapper);
  await settle();
  return wrapper;
}
afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = "";
  useNuxtApp().$queryClient.clear();
  vi.unstubAllGlobals();
});

const TITLES = {
  en: { "": "Account", "/addresses": "Addresses", "/wallet": "Wallet", "/favorites": "Favorites" },
  fa: { "": "حساب کاربری", "/addresses": "نشانی‌ها", "/wallet": "کیف پول", "/favorites": "علاقه‌مندی‌ها" },
};
const HELPERS = {
  en: { "/addresses": "Checkout selects one of these. One address is the default.", "/wallet": "The balance changes only after a payment is verified.", "/favorites": "A favorite is the perfume, not a bottle size." },
  fa: { "/addresses": "در پرداخت یکی از این نشانی‌ها انتخاب می‌شود. یک نشانی پیش‌فرض است.", "/wallet": "موجودی فقط پس از تأیید پرداخت تغییر می‌کند.", "/favorites": "علاقه‌مندی خود عطر است، نه اندازهٔ بطری." },
};

describe.each(["en", "fa"] as const)("profile shell (%s)", (locale) => {
  describe.each([true, false])("desktop=%s", (desktop) => {
    it.each(["", "/addresses", "/wallet", "/favorites"] as const)("renders /profile%s inside one parent page with one h1", async (suffix) => {
      const wrapper = await openProfile(locale, `/profile${suffix}`, desktop);
      expect(wrapper.findAll('[data-page="profile"]')).toHaveLength(1);
      const headings = wrapper.findAll("h1");
      expect(headings).toHaveLength(1);
      expect(headings[0]!.text()).toBe(TITLES[locale][suffix]);
      expect(wrapper.findAll('[data-slot="profile-nav"]')).toHaveLength(1);
      expect(wrapper.find('[data-slot="profile-nav"]').attributes("data-variant")).toBe(desktop ? "sidebar" : "pills");
      expect(wrapper.find('a[aria-current="page"][data-section]').attributes("href")).toBe(`${locale === "en" ? "/en" : ""}/profile${suffix}`);
    });
  });

  it("shows the one-line helper under Addresses, Wallet and Favorites but no subtitle under Account", async () => {
    for (const suffix of ["/addresses", "/wallet", "/favorites"] as const) {
      const wrapper = await openProfile(locale, `/profile${suffix}`, true);
      expect(wrapper.find('[data-slot="profile-helper"]').text()).toBe(HELPERS[locale][suffix]);
      wrapper.unmount();
      mounted.pop();
      document.body.innerHTML = "";
    }
    const account = await openProfile(locale, "/profile", true);
    expect(account.find('[data-slot="profile-helper"]').exists()).toBe(false);
  });

  it("marks no header item active and marks the mobile Profile tab active", async () => {
    const desktop = await openProfile(locale, "/profile/wallet", true);
    expect(desktop.find('[data-slot="site-header"] [aria-current="page"]').exists()).toBe(false);
    desktop.unmount();
    mounted.pop();
    document.body.innerHTML = "";
    const phone = await openProfile(locale, "/profile/wallet", false);
    const tabs = phone.findAll('[data-slot="mobile-tab-bar"] [aria-current="page"]');
    expect(tabs).toHaveLength(1);
    expect(tabs[0]!.attributes("href")).toBe(`${locale === "en" ? "/en" : ""}/profile`);
  });

  it("asks crawlers not to index the page", async () => {
    await openProfile(locale, "/profile", true);
    const robots = document.head.querySelector('meta[name="robots"]');
    expect(robots?.getAttribute("content")).toContain("noindex");
  });

  it("has no axe violations in the sidebar and in the pill layout", async () => {
    for (const desktop of [true, false]) {
      const wrapper = await openProfile(locale, "/profile/addresses", desktop);
      expect(await axeViolations(wrapper.element.parentElement ?? document.body), `desktop=${desktop}`).toEqual([]);
      wrapper.unmount();
      mounted.pop();
      document.body.innerHTML = "";
    }
  });
});

describe("ProfileSection", () => {
  async function mountSection(props: { section: "account" | "addresses" | "wallet" | "favorites"; error?: boolean }, onRetry = vi.fn()) {
    await useNuxtApp().$i18n.setLocale("en");
    const host = defineComponent({
      setup: () => () => h(ProfileSection, { ...props, onRetry }, { default: () => h("p", { "data-test": "content" }, "Section content") }),
    });
    const wrapper = await mountSuspended(host, { route: "/en/profile", attachTo: document.body });
    mounted.push(wrapper);
    return { wrapper, onRetry };
  }

  it("renders its content below the heading", async () => {
    const { wrapper } = await mountSection({ section: "wallet" });
    expect(wrapper.find("h1").text()).toBe("Wallet");
    expect(wrapper.find('[data-test="content"]').exists()).toBe(true);
    expect(wrapper.find('[data-slot="profile-error"]').exists()).toBe(false);
  });

  it("names the section region by its heading and lets the heading take focus", async () => {
    const { wrapper } = await mountSection({ section: "favorites" });
    const section = wrapper.find("section");
    expect(document.getElementById(section.attributes("aria-labelledby")!)?.tagName).toBe("H1");
    expect(wrapper.find("h1").attributes("tabindex")).toBe("-1");
  });

  it("on a failed query keeps the heading and helper, replaces the content with an inline Retry and emits retry", async () => {
    const { wrapper, onRetry } = await mountSection({ section: "addresses", error: true });
    expect(wrapper.find("h1").text()).toBe("Addresses");
    expect(wrapper.find('[data-slot="profile-helper"]').exists()).toBe(true);
    expect(wrapper.find('[data-test="content"]').exists()).toBe(false);
    const error = wrapper.find('[data-slot="profile-error"]');
    expect(error.attributes("role")).toBe("alert");
    expect(error.text()).toContain("We couldn't load this section.");
    const retry = wrapper.find('button[data-slot="profile-retry"]');
    expect(retry.text()).toBe("Try again");
    await retry.trigger("click");
    expect(onRetry).toHaveBeenCalledOnce();
  });

  it("has no axe violations in the error state", async () => {
    const { wrapper } = await mountSection({ section: "wallet", error: true });
    expect(await axeViolations(wrapper.element.parentElement!)).toEqual([]);
  });
});
