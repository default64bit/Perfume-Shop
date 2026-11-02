import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { defineComponent, h } from "vue";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import AdminSidebar from "~/components/admin/AdminSidebar.vue";
import AdminTopBar from "~/components/admin/AdminTopBar.vue";
import { SidebarProvider } from "@/components/ui/sidebar";
import { ADMIN_NAV } from "~~/shared/constants/admin-nav";
import { PERMISSION_KEYS } from "~~/shared/constants/permissions";

let permissions: string[] = [];
registerEndpoint("/api/v1/auth/session", () => ({
  loggedIn: true,
  user: { givenName: "Sara", familyName: null, isAdmin: true, permissions },
}));

let navCounts: { status: number; body: unknown } = { status: 200, body: {} };
let navCountRequests = 0;
registerEndpoint("/api/v1/admin/nav-counts", (event) => {
  navCountRequests += 1;
  if (navCounts.status !== 200) {
    event.node.res.statusCode = navCounts.status;
    return { statusCode: navCounts.status };
  }
  return navCounts.body;
});

const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 40));
  await flushPromises();
};
const Page = defineComponent({ render: () => h("div") });
const added: string[] = [];
const addPage = (name: string, path: string) => {
  useRouter().addRoute({ name: `${name}___fa`, path, component: Page });
  added.push(`${name}___fa`);
};
const mounted: { unmount: () => void }[] = [];
async function mountInProvider(component: object, route = "/admin") {
  const Wrapper = defineComponent({ render: () => h(SidebarProvider, null, { default: () => h(component) }) });
  const wrapper = await mountSuspended(Wrapper, { attachTo: document.body, route });
  mounted.push(wrapper);
  await settle();
  return wrapper;
}

describe("admin navigation", () => {
  beforeEach(() => {
    useNuxtApp().$queryClient.clear();
    permissions = [];
    navCounts = { status: 200, body: {} };
    navCountRequests = 0;
  });
  afterEach(() => {
    mounted.splice(0).forEach((w) => w.unmount());
    added.splice(0).forEach((name) => useRouter().removeRoute(name));
    document.body.innerHTML = "";
  });

  it("shows the Dashboard plus each item the admin may open, under its group", async () => {
    permissions = ["view-users", "manage-discounts"];
    const wrapper = await mountInProvider(AdminSidebar);
    const hrefs = wrapper.findAll('[data-slot="sidebar-content"] a').map((a) => a.attributes("href"));
    expect(hrefs).toEqual(["/admin", "/admin/discounts", "/admin/users"]);
    expect(wrapper.findAll('[data-slot="sidebar-group-label"]')).toHaveLength(2);
  });

  it("shows only the Dashboard, with no group headings, for an admin holding no page permission", async () => {
    const wrapper = await mountInProvider(AdminSidebar);
    const links = wrapper.findAll('[data-slot="sidebar-content"] a');
    expect(links).toHaveLength(1);
    expect(links[0]!.attributes("href")).toBe("/admin");
    expect(wrapper.find('[data-slot="sidebar-group-label"]').exists()).toBe(false);
  });

  it("shows every declared destination, each with its page, to an admin holding every permission", async () => {
    permissions = [...PERMISSION_KEYS];
    const wrapper = await mountInProvider(AdminSidebar);
    expect(wrapper.findAll('[data-slot="sidebar-content"] a')).toHaveLength(ADMIN_NAV.length);
    expect(wrapper.findAll('[data-slot="sidebar-group-label"]')).toHaveLength(5);
  });

  it("shows an item once its page exists and the admin holds the permission, under its group", async () => {
    addPage("admin-users", "/admin/users");
    permissions = ["view-users"];
    const wrapper = await mountInProvider(AdminSidebar);
    const hrefs = wrapper.findAll('[data-slot="sidebar-content"] a').map((a) => a.attributes("href"));
    expect(hrefs).toEqual(["/admin", "/admin/users"]);
    expect(wrapper.findAll('[data-slot="sidebar-group-label"]')).toHaveLength(1);
  });

  it("hides the item for an admin without the permission, even though its page exists", async () => {
    permissions = ["manage-brands"];
    const wrapper = await mountInProvider(AdminSidebar);
    const hrefs = wrapper.findAll('[data-slot="sidebar-content"] a').map((a) => a.attributes("href"));
    expect(hrefs).toEqual(["/admin", "/admin/brands"]);
  });

  it("marks the active item with aria-current and derives the breadcrumb from the config", async () => {
    addPage("admin-users", "/admin/users");
    permissions = ["view-users"];
    const sidebar = await mountInProvider(AdminSidebar, "/admin/users");
    expect(sidebar.find('a[aria-current="page"]').attributes("href")).toBe("/admin/users");
    const bar = await mountInProvider(AdminTopBar, "/admin/users");
    const crumbs = bar.findAll('[data-slot="breadcrumb-item"], li').map((li) => li.text()).filter(Boolean);
    expect(crumbs).toEqual(["افراد", "کاربران"]);
    expect(bar.find('[aria-current="page"]').text()).toBe("کاربران");
  });

  it("shows a single Dashboard crumb on the Dashboard", async () => {
    const bar = await mountInProvider(AdminTopBar, "/admin");
    expect(bar.find('[aria-current="page"]').text()).toBe("داشبورد");
    expect(bar.findAll("li").filter((li) => li.text()).length).toBe(1);
  });
});

describe("admin navigation queue counts", () => {
  const badge = (wrapper: Awaited<ReturnType<typeof mountInProvider>>) => wrapper.find('[data-slot="admin-nav-count"]');
  const reviewsLink = (wrapper: Awaited<ReturnType<typeof mountInProvider>>) => wrapper.find('a[href$="/admin/reviews"]');

  beforeEach(async () => {
    useNuxtApp().$queryClient.clear();
    permissions = ["moderate-reviews"];
    navCounts = { status: 200, body: { pendingReviews: 12 } };
    navCountRequests = 0;
  });
  afterEach(() => {
    mounted.splice(0).forEach((w) => w.unmount());
    document.body.innerHTML = "";
  });

  it("shows the pending count in Persian digits, with the count in the link's accessible name", async () => {
    const wrapper = await mountInProvider(AdminSidebar);
    expect(badge(wrapper).text()).toBe("۱۲");
    expect(badge(wrapper).attributes("data-slot")).toBe("admin-nav-count");
    expect(reviewsLink(wrapper).attributes("aria-label")).toBe("نظرات، ۱۲ مورد در انتظار تأیید");
  });

  it("shows Western digits and the English name in en", async () => {
    const wrapper = await mountInProvider(AdminSidebar, "/en/admin");
    expect(badge(wrapper).text()).toBe("12");
    expect(reviewsLink(wrapper).attributes("aria-label")).toBe("Reviews, 12 waiting for verification");
  });

  it("caps the badge at 99+ in both locales, but names the real count", async () => {
    navCounts = { status: 200, body: { pendingReviews: 120 } };
    const fa = await mountInProvider(AdminSidebar);
    expect(badge(fa).text()).toBe("۹۹+");
    expect(reviewsLink(fa).attributes("aria-label")).toContain("۱۲۰");
    fa.unmount();
    useNuxtApp().$queryClient.clear();
    const en = await mountInProvider(AdminSidebar, "/en/admin");
    expect(badge(en).text()).toBe("99+");
  });

  it("shows no badge and no extra name at zero", async () => {
    navCounts = { status: 200, body: { pendingReviews: 0 } };
    const wrapper = await mountInProvider(AdminSidebar);
    expect(badge(wrapper).exists()).toBe(false);
    expect(reviewsLink(wrapper).attributes("aria-label")).toBeUndefined();
  });

  it("shows no item and no badge for an admin without the permission, yet still asks once for the bell's count", async () => {
    permissions = ["view-users"];
    const wrapper = await mountInProvider(AdminSidebar);
    expect(reviewsLink(wrapper).exists()).toBe(false);
    expect(badge(wrapper).exists()).toBe(false);
    expect(navCountRequests).toBe(1);
  });

  it("keeps the menu working with no badge when the request fails", async () => {
    navCounts = { status: 500, body: null };
    const wrapper = await mountInProvider(AdminSidebar);
    expect(badge(wrapper).exists()).toBe(false);
    expect(reviewsLink(wrapper).exists()).toBe(true);
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
  });

  it("is hidden while the sidebar is collapsed to icons (the shadcn default)", async () => {
    const wrapper = await mountInProvider(AdminSidebar);
    expect(badge(wrapper).classes().join(" ")).toContain("group-data-[collapsible=icon]:hidden");
  });

  it("fetches once on mount and is never polled", async () => {
    await mountInProvider(AdminSidebar);
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(navCountRequests).toBe(1);
  });
});
