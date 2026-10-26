import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h } from "vue";
import { flushPromises } from "@vue/test-utils";
import { mockNuxtImport, mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import AdminUserMenu from "~/components/admin/AdminUserMenu.vue";
import AdminPageHeader from "~/components/admin/AdminPageHeader.vue";
import AdminLayout from "~/layouts/admin.vue";

const { navigateToMock, toastSuccess, toastError } = vi.hoisted(() => ({
  navigateToMock: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));
mockNuxtImport("navigateTo", () => navigateToMock);
vi.mock("vue-sonner", () => ({ toast: { success: toastSuccess, error: toastError } }));

let session: unknown = { loggedIn: true, user: { givenName: "Sara", familyName: "Rad", isAdmin: true, permissions: [] } };
let logoutStatus = 204;
registerEndpoint("/api/v1/auth/session", () => session);
registerEndpoint("/api/v1/auth/logout", {
  method: "POST",
  handler: (event) => {
    event.node.res.statusCode = logoutStatus;
    return logoutStatus === 204 ? null : { statusCode: logoutStatus };
  },
});

const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 40));
  await flushPromises();
};
const mounted: { unmount: () => void }[] = [];
async function mount(component: object, options: Record<string, unknown> = {}) {
  const wrapper = await mountSuspended(component, { attachTo: document.body, ...options });
  mounted.push(wrapper);
  await settle();
  return wrapper;
}
async function openMenu(wrapper: Awaited<ReturnType<typeof mount>>) {
  await wrapper.find("button[aria-haspopup=menu]").trigger("keydown", { key: "Enter" });
  await settle();
}
const items = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];

describe("admin shell", () => {
  beforeEach(() => {
    useNuxtApp().$queryClient.clear();
    session = { loggedIn: true, user: { givenName: "Sara", familyName: "Rad", isAdmin: true, permissions: [] } };
    logoutStatus = 204;
    navigateToMock.mockReset();
    toastSuccess.mockReset();
    toastError.mockReset();
    sessionStorage.clear();
  });
  afterEach(() => {
    mounted.splice(0).forEach((w) => w.unmount());
    document.body.innerHTML = "";
  });

  describe("user menu", () => {
    it("shows the name and offers Notification settings, Language, Dark mode, Back to shop and Sign out, each with an icon", async () => {
      const wrapper = await mount(AdminUserMenu);
      await openMenu(wrapper);
      expect(document.querySelector('[role="menu"]')!.textContent).toContain("Sara Rad");
      expect(items()).toHaveLength(4);
      expect(document.querySelectorAll('[role="menuitemcheckbox"]')).toHaveLength(1);
      for (const entry of [...items(), ...document.querySelectorAll<HTMLElement>('[role="menuitemcheckbox"]')]) expect(entry.querySelector("svg")).not.toBeNull();
      expect(items()[0]!.textContent).toContain("تنظیمات اعلان");
      expect(items()[0]!.getAttribute("href") ?? items()[0]!.querySelector("a")?.getAttribute("href")).toBe("/admin/account/notifications");
    });

    it("shows a generic label, never an empty string, when the given name is null", async () => {
      session = { loggedIn: true, user: { givenName: null, familyName: null, isAdmin: true, permissions: [] } };
      const wrapper = await mount(AdminUserMenu);
      await openMenu(wrapper);
      const label = document.querySelector('[data-slot="admin-user-label"]')!.textContent!.trim();
      expect(label.length).toBeGreaterThan(0);
      expect(label).not.toContain("null");
    });

    it("Back to shop is a hard navigation to the localized home", async () => {
      const wrapper = await mount(AdminUserMenu);
      await openMenu(wrapper);
      items()[2]!.click();
      await settle();
      expect(navigateToMock).toHaveBeenCalledWith("/", { external: true });
    });

    it("sign out hard-navigates home and queues the success toast for the storefront", async () => {
      const wrapper = await mount(AdminUserMenu);
      await openMenu(wrapper);
      items()[3]!.click();
      await settle();
      expect(navigateToMock).toHaveBeenCalledWith("/", { external: true });
      expect(sessionStorage.getItem("flash-toast")).toBe("signedOut");
      expect(toastError).not.toHaveBeenCalled();
    });

    it("stays in the panel with an error toast when sign out fails", async () => {
      logoutStatus = 500;
      const wrapper = await mount(AdminUserMenu);
      await openMenu(wrapper);
      items()[3]!.click();
      await settle();
      expect(navigateToMock).not.toHaveBeenCalled();
      expect(toastError).toHaveBeenCalledTimes(1);
      expect(sessionStorage.getItem("flash-toast")).toBeNull();
    });
  });

  describe("page header", () => {
    it("renders crumbs with the last one as plain current-page text, plus title and actions", async () => {
      const wrapper = await mount(AdminPageHeader, {
        props: { title: "Users", crumbs: [{ label: "People", to: "/admin" }, { label: "Users" }] },
        slots: { actions: "<button>New</button>" },
      });
      expect(wrapper.find("h1").text()).toBe("Users");
      expect(wrapper.find('[aria-current="page"]').text()).toBe("Users");
      expect(wrapper.find("a").text()).toBe("People");
      expect(wrapper.text()).toContain("New");
    });
  });

  describe("layout", () => {
    it("keeps the sidebar and top bar when a page throws, with an inline alert and a working Retry", async () => {
      let fail = true;
      const Page = defineComponent({
        setup: () => () => {
          if (fail) throw new Error("boom");
          return h("p", { id: "page-ok" }, "fine");
        },
      });
      const wrapper = await mount(AdminLayout, { slots: { default: () => h(Page) } });
      expect(wrapper.find('[data-slot="sidebar"]').exists()).toBe(true);
      expect(wrapper.find('[data-slot="admin-top-bar"]').exists()).toBe(true);
      expect(wrapper.find('[role="alert"]').exists()).toBe(true);
      fail = false;
      await wrapper.find('[data-slot="admin-retry"]').trigger("click");
      await settle();
      expect(wrapper.find("#page-ok").exists()).toBe(true);
      expect(wrapper.find('[role="alert"]').exists()).toBe(false);
    });

    it("keeps the language and theme switches out of the top bar (they live in the user menu), with no storefront chrome", async () => {
      const wrapper = await mount(AdminLayout, { slots: { default: () => h("p", "x") } });
      expect(wrapper.find('[data-slot="appearance-switch"]').exists()).toBe(false);
      expect(wrapper.find('[data-slot="language-switch-trigger"]').exists()).toBe(false);
      expect(wrapper.find('[data-slot="site-header"], [data-slot="site-footer"]').exists()).toBe(false);
    });
  });
});
