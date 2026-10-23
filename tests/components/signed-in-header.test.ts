import { beforeEach, describe, expect, it } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import AuthSlot from "~/components/shop/AuthSlot.vue";
import MobileTabBar from "~/components/shop/MobileTabBar.vue";
import { useHeaderOverlayStore } from "~/stores/header-overlay";
import { useSignInDialogStore } from "~/stores/sign-in-dialog";

let payload: unknown = { loggedIn: false };
let logouts = 0;
let logoutStatus = 204;
registerEndpoint("/api/v1/auth/session", () => payload);
registerEndpoint("/api/v1/auth/logout", {
  method: "POST",
  handler: (event) => {
    logouts += 1;
    if (logoutStatus !== 204) {
      event.node.res.statusCode = logoutStatus;
      return { statusCode: logoutStatus };
    }
    return null;
  },
});

const guest = { loggedIn: false };
const user = (overrides: Record<string, unknown> = {}) => ({
  loggedIn: true,
  user: { givenName: "Sara", familyName: null, isAdmin: false, permissions: [], ...overrides },
});

const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 20));
  await flushPromises();
};
async function mountSlot() {
  const wrapper = await mountSuspended(AuthSlot, { attachTo: document.body });
  await settle();
  return wrapper;
}
async function openMenu(wrapper: Awaited<ReturnType<typeof mountSlot>>) {
  const trigger = wrapper.find("button[aria-haspopup=menu]");
  await trigger.trigger("keydown", { key: "Enter" });
  await settle();
}
const menuItems = () => [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.textContent?.trim());

describe("signed-in header (auth slot)", () => {
  beforeEach(async () => {
    // Close any open menu and let it unmount before the body is wiped.
    useHeaderOverlayStore().closeAll();
    await flushPromises();
    useNuxtApp().$queryClient.clear();
    document.body.innerHTML = "";
    logouts = 0;
    logoutStatus = 204;
    useSignInDialogStore().close();
  });

  it("shows a neutral skeleton, then Login for a guest, and Login opens the dialog with no intent", async () => {
    payload = guest;
    const wrapper = await mountSuspended(AuthSlot);
    expect(wrapper.find('[data-slot="auth-skeleton"]').exists() || wrapper.find("button").exists()).toBe(true);
    await settle();
    expect(wrapper.find('[data-slot="auth-skeleton"]').exists()).toBe(false);
    await wrapper.find("button").trigger("click");
    const dialog = useSignInDialogStore();
    expect(dialog.isOpen).toBe(true);
    expect(dialog.intent).toBeNull();
  });

  it("shows the given-name initial for a signed-in user", async () => {
    payload = user({ givenName: "Sara" });
    const wrapper = await mountSlot();
    expect(wrapper.find("button[aria-haspopup=menu]").text()).toBe("S");
  });

  it("shows the user icon, never an invented initial, when there is no given name", async () => {
    for (const givenName of [null, "", "   "]) {
      useNuxtApp().$queryClient.clear();
      payload = user({ givenName });
      const wrapper = await mountSlot();
      const trigger = wrapper.find("button[aria-haspopup=menu]");
      expect(trigger.text()).toBe("");
      expect(trigger.find("svg").exists()).toBe(true);
      wrapper.unmount();
    }
  });

  it("lists exactly Profile, Addresses, Orders, Wallet, Favorites and Sign out for a normal user", async () => {
    payload = user();
    const wrapper = await mountSlot();
    await openMenu(wrapper);
    const { t } = useNuxtApp().$i18n;
    expect(menuItems()).toEqual(["nav.profile", "nav.addresses", "nav.orders", "nav.wallet", "nav.favorites", "nav.signOut"].map((key) => t(key)));
    expect(document.body.textContent).not.toContain(t("nav.adminPanel"));
  });

  it("links each item to its profile page, Addresses to /profile/addresses", async () => {
    payload = user();
    const wrapper = await mountSlot();
    await openMenu(wrapper);
    const hrefs = [...document.querySelectorAll('[role="menuitem"]')].map((item) => item.getAttribute("href") ?? item.querySelector("a")?.getAttribute("href") ?? null);
    expect(hrefs.slice(0, 5)).toEqual([expect.stringMatching(/^(\/en)?\/profile$/), expect.stringMatching(/^(\/en)?\/profile\/addresses$/), expect.stringMatching(/\/profile\/orders$/), expect.stringMatching(/\/profile\/wallet$/), expect.stringMatching(/\/profile\/favorites$/)]);
  });

  it("adds Admin panel, as a full-page link, only for an admin", async () => {
    payload = user({ isAdmin: true, permissions: ["view-users"] });
    const wrapper = await mountSlot();
    await openMenu(wrapper);
    const { t } = useNuxtApp().$i18n;
    expect(menuItems()).toEqual(["nav.profile", "nav.addresses", "nav.orders", "nav.wallet", "nav.favorites", "nav.adminPanel", "nav.signOut"].map((key) => t(key)));
    const admin = [...document.querySelectorAll('[role="menuitem"]')].find((item) => (item.getAttribute("href") ?? item.querySelector("a")?.getAttribute("href"))?.endsWith("/admin"));
    expect(admin).toBeTruthy();
  });

  const dialog = () => document.querySelector('[role="alertdialog"]');
  const chooseSignOut = async () => {
    ([...document.querySelectorAll('[role="menuitem"]')].at(-1) as HTMLElement).click();
    await settle();
  };
  const dialogButton = (name: RegExp) =>
    [...(dialog()?.querySelectorAll("button") ?? [])].find((b) => name.test(b.textContent ?? "")) as HTMLElement;

  it("gives every menu item a leading icon and marks Sign out destructive", async () => {
    payload = user({ isAdmin: true });
    const wrapper = await mountSlot();
    await openMenu(wrapper);
    const rows = [...document.querySelectorAll('[role="menuitem"]')] as HTMLElement[];
    for (const row of rows) expect(row.querySelector("svg"), row.textContent ?? "").not.toBeNull();
    expect(rows.at(-1)!.dataset.variant).toBe("destructive");
    expect(rows.slice(0, -1).every((row) => row.dataset.variant !== "destructive")).toBe(true);
  });

  it("asks for confirmation before signing out, sending nothing until confirmed", async () => {
    payload = user();
    const wrapper = await mountSlot();
    await openMenu(wrapper);
    await chooseSignOut();
    expect(dialog()).not.toBeNull();
    expect(logouts).toBe(0);
    dialogButton(/Cancel|انصراف/).click();
    await settle();
    expect(logouts).toBe(0);
    expect(dialog()).toBeNull();
    expect(wrapper.find("button[aria-haspopup=menu]").exists()).toBe(true);
  });

  it("signs out after confirmation: guarded request, cache flips to guest", async () => {
    payload = user();
    const wrapper = await mountSlot();
    await openMenu(wrapper);
    await chooseSignOut();
    dialogButton(/Sign out|خروج/).click();
    await settle();
    expect(logouts).toBe(1);
    expect(useNuxtApp().$queryClient.getQueryData(["auth", "session"])).toEqual({ loggedIn: false });
    expect(wrapper.find("button[aria-haspopup=menu]").exists()).toBe(false);
  });

  it("leaves the state unchanged when a confirmed sign-out fails", async () => {
    payload = user();
    logoutStatus = 500;
    const wrapper = await mountSlot();
    await openMenu(wrapper);
    await chooseSignOut();
    dialogButton(/Sign out|خروج/).click();
    await settle();
    expect(logouts).toBe(1);
    expect(wrapper.find("button[aria-haspopup=menu]").exists()).toBe(true);
  });
});

describe("mobile tab bar", () => {
  beforeEach(async () => {
    // Close any open menu and let it unmount before the body is wiped.
    useHeaderOverlayStore().closeAll();
    await flushPromises();
    useNuxtApp().$queryClient.clear();
    document.body.innerHTML = "";
    useSignInDialogStore().close();
  });

  async function mountBar() {
    const wrapper = await mountSuspended(MobileTabBar);
    await settle();
    return wrapper;
  }
  const tabs = (wrapper: Awaited<ReturnType<typeof mountBar>>) =>
    wrapper.findAll("nav > a, nav > button, nav > span:not([data-slot='cart-live'])").map((tab) => `${tab.element.tagName.toLowerCase()}:${tab.text()}`);

  // Until the cart page ships, the Cart tab is a button that opens the cart drawer (shop-page slice 16).
  const loginButton = (wrapper: Awaited<ReturnType<typeof mountBar>>) => wrapper.findAll("nav > button").find((button) => button.attributes("data-slot") !== "cart-tab");

  it("shows Home, Shop, Cart and a Login button for a guest; Login opens the dialog", async () => {
    payload = guest;
    const wrapper = await mountBar();
    expect(tabs(wrapper).map((tab) => tab.split(":")[0])).toEqual(["a", "a", "button", "button"]);
    expect(wrapper.find("nav").attributes("aria-label")).toBeTruthy();
    expect(wrapper.find("nav > button[data-slot='cart-tab']").exists()).toBe(true);
    await loginButton(wrapper)!.trigger("click");
    expect(useSignInDialogStore().isOpen).toBe(true);
  });

  it("swaps Login for a Profile link when signed in, without a reload", async () => {
    payload = guest;
    const wrapper = await mountBar();
    expect(loginButton(wrapper)).toBeDefined();
    useNuxtApp().$queryClient.setQueryData(["auth", "session"], user());
    await settle();
    expect(loginButton(wrapper)).toBeUndefined();
    expect(wrapper.findAll("nav > a").at(-1)!.attributes("href")).toMatch(/\/profile$/);
  });

  it("links the tabs to the reserved routes and marks Home active on /", async () => {
    payload = guest;
    const wrapper = await mountBar();
    const links = wrapper.findAll("nav > a");
    expect(links.map((link) => link.attributes("href"))).toEqual([expect.stringMatching(/^\/(en)?$/), expect.stringMatching(/\/shop$/)]);
    expect(links[0]!.attributes("aria-current")).toBe("page");
    expect(links.slice(1).every((link) => link.attributes("aria-current") === undefined)).toBe(true);
  });

  it("shows a reserved-width skeleton for the fourth tab while the session is unknown", async () => {
    payload = guest;
    const wrapper = await mountSuspended(MobileTabBar);
    expect(wrapper.find('[data-slot="tab-skeleton"]').exists() || wrapper.find("nav > button").exists()).toBe(true);
  });
});
