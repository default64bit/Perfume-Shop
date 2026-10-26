import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import SiteFooter from "~/components/shop/SiteFooter.vue";
import { useSignInDialogStore } from "~/stores/sign-in-dialog";

let payload: unknown = { loggedIn: false };
let logouts = 0;
let logoutStatus = 204;
registerEndpoint("/api/v1/auth/session", () => payload);
registerEndpoint("/api/v1/public/site-info", () => ({ hasFaqs: false }));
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
const user = { loggedIn: true, user: { givenName: "Sara", familyName: null, isAdmin: false, permissions: [] } };

const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 30));
  await flushPromises();
};
const mounted: Array<{ unmount: () => void }> = [];
async function mountFooter(locale: "fa" | "en" = "en") {
  await useNuxtApp().$i18n.setLocale(locale);
  const wrapper = await mountSuspended(SiteFooter, { route: locale === "en" ? "/en" : "/", attachTo: document.body });
  mounted.push(wrapper);
  await settle();
  return wrapper;
}
const account = (wrapper: Awaited<ReturnType<typeof mountFooter>>) => wrapper.findAll("nav").at(-1)!;
const dialog = () => document.querySelector('[role="alertdialog"]');
const dialogButton = (name: RegExp) => [...(dialog()?.querySelectorAll("button") ?? [])].find((b) => name.test(b.textContent ?? "")) as HTMLElement;

beforeEach(() => {
  useNuxtApp().$queryClient.clear();
  logouts = 0;
  logoutStatus = 204;
  useSignInDialogStore().close();
});
afterEach(async () => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  await flushPromises();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe.each(["en", "fa"] as const)("footer Account column (%s)", (locale) => {
  it("lists Profile, Orders, Wallet and Sign out for a signed-in user, and no Sign in", async () => {
    payload = user;
    const wrapper = await mountFooter(locale);
    const { t } = useNuxtApp().$i18n;
    const column = account(wrapper);
    const items = column.findAll("li").map((item) => item.text());
    expect(items).toEqual(["nav.profile", "nav.orders", "nav.wallet", "nav.signOut"].map((key) => t(key)));
    expect(column.text()).not.toContain(t("footer.signIn"));
    const links = column.findAll("a").map((link) => link.attributes("href"));
    expect(links).toEqual([expect.stringMatching(/\/profile$/), expect.stringMatching(/\/profile\/orders$/), expect.stringMatching(/\/profile\/wallet$/)]);
    const signOut = column.find("button");
    expect(signOut.text()).toBe(t("nav.signOut"));
    expect(signOut.attributes("type")).toBe("button");
  });

  it("asks for confirmation first: nothing is sent, and Cancel leaves the session", async () => {
    payload = user;
    const wrapper = await mountFooter(locale);
    await account(wrapper).find("button").trigger("click");
    await settle();
    expect(dialog()).not.toBeNull();
    expect(logouts).toBe(0);
    dialogButton(/Cancel|انصراف/).click();
    await settle();
    expect(dialog()).toBeNull();
    expect(logouts).toBe(0);
    expect(account(wrapper).find("button").exists()).toBe(true);
    expect(useNuxtApp().$queryClient.getQueryData(["auth", "session"])).toMatchObject({ loggedIn: true });
  });

  it("signs out after confirmation, exactly as the avatar menu does", async () => {
    payload = user;
    const wrapper = await mountFooter(locale);
    await account(wrapper).find("button").trigger("click");
    await settle();
    dialogButton(/Sign out|خروج/).click();
    await settle();
    expect(logouts).toBe(1);
    expect(useNuxtApp().$queryClient.getQueryData(["auth", "session"])).toEqual({ loggedIn: false });
    await settle();
    // The column flips to the guest state: a Sign in button and no Sign out.
    expect(account(wrapper).text()).toContain(useNuxtApp().$i18n.t("footer.signIn"));
    expect(account(wrapper).text()).not.toContain(useNuxtApp().$i18n.t("nav.orders"));
  });

  it("leaves the session unchanged when a confirmed sign-out fails", async () => {
    payload = user;
    logoutStatus = 500;
    const wrapper = await mountFooter(locale);
    await account(wrapper).find("button").trigger("click");
    await settle();
    dialogButton(/Sign out|خروج/).click();
    await settle();
    expect(logouts).toBe(1);
    expect(useNuxtApp().$queryClient.getQueryData(["auth", "session"])).toMatchObject({ loggedIn: true });
    expect(account(wrapper).findAll("li").map((item) => item.text())).toContain(useNuxtApp().$i18n.t("nav.signOut"));
  });
});

describe("footer Account column for a guest", () => {
  it("still shows only Sign in, which opens the dialog", async () => {
    payload = guest;
    const wrapper = await mountFooter("en");
    const column = account(wrapper);
    expect(column.findAll("li")).toHaveLength(0);
    expect(column.find("button").text()).toBe("Sign in");
    await column.find("button").trigger("click");
    expect(useSignInDialogStore().isOpen).toBe(true);
  });
});
