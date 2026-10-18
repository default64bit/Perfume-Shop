import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mockNuxtImport, mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import AdminSessionEndedDialog from "~/components/admin/AdminSessionEndedDialog.vue";
import { useAdminSessionStore } from "~/stores/admin-session";
import { AUTH_SESSION_KEY } from "~/composables/useAuthSession";

const { navigateToMock, toastError } = vi.hoisted(() => ({ navigateToMock: vi.fn(), toastError: vi.fn() }));
mockNuxtImport("navigateTo", () => navigateToMock);
vi.mock("vue-sonner", () => ({ toast: { success: vi.fn(), error: toastError } }));

let status = 401;
let calls = 0;
registerEndpoint("/api/v1/admin/test", (event) => {
  calls += 1;
  event.node.res.statusCode = status;
  return { statusCode: status, data: { code: status === 401 ? "unauthenticated" : "forbidden" } };
});
registerEndpoint("/api/v1/auth/session", () => ({ loggedIn: true, user: { givenName: null, familyName: null, isAdmin: true, permissions: [] } }));

const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 40));
  await flushPromises();
};
const adminFetch = () => $fetch("/api/v1/admin/test");
const mounted: { unmount: () => void }[] = [];

describe("admin API failures in the client", () => {
  beforeEach(() => {
    const client = useNuxtApp().$queryClient;
    client.clear();
    useAdminSessionStore().$reset();
    navigateToMock.mockReset();
    toastError.mockReset();
    calls = 0;
    status = 401;
  });
  afterEach(() => {
    mounted.splice(0).forEach((w) => w.unmount());
    document.body.innerHTML = "";
  });

  it("marks the session ended on a 401 from a query, without retrying", async () => {
    await useNuxtApp().$queryClient.fetchQuery({ queryKey: ["t"], queryFn: adminFetch }).catch(() => undefined);
    await settle();
    expect(useAdminSessionStore().ended).toBe(true);
    expect(calls).toBe(1);
  });

  it("opens one dialog however many calls fail together", async () => {
    const client = useNuxtApp().$queryClient;
    await Promise.allSettled([1, 2, 3].map((n) => client.fetchQuery({ queryKey: ["t", n], queryFn: adminFetch })));
    await settle();
    const wrapper = await mountSuspended(AdminSessionEndedDialog, { attachTo: document.body });
    mounted.push(wrapper);
    await settle();
    expect(document.querySelectorAll('[role="alertdialog"]')).toHaveLength(1);
  });

  it("cannot be dismissed with Escape and its button hard-navigates to the storefront home", async () => {
    useAdminSessionStore().end();
    const wrapper = await mountSuspended(AdminSessionEndedDialog, { attachTo: document.body });
    mounted.push(wrapper);
    await settle();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await settle();
    expect(document.querySelector('[role="alertdialog"]')).not.toBeNull();
    document.querySelector<HTMLButtonElement>('[data-slot="admin-session-ended-action"]')!.click();
    await settle();
    expect(navigateToMock).toHaveBeenCalledWith("/", { external: true });
  });

  it("invalidates the session and toasts on a 403 from a mutation", async () => {
    status = 403;
    const client = useNuxtApp().$queryClient;
    client.setQueryData(AUTH_SESSION_KEY, { loggedIn: true });
    await client.getMutationCache().build(client, { mutationFn: adminFetch }).execute(undefined).catch(() => undefined);
    await settle();
    expect(toastError).toHaveBeenCalledTimes(1);
    expect(client.getQueryState(AUTH_SESSION_KEY)?.isInvalidated).toBe(true);
    expect(useAdminSessionStore().ended).toBe(false);
  });

  it("invalidates the session on a 403 from a read without a toast (the page shows the inline alert)", async () => {
    status = 403;
    const client = useNuxtApp().$queryClient;
    client.setQueryData(AUTH_SESSION_KEY, { loggedIn: true });
    await client.fetchQuery({ queryKey: ["t"], queryFn: adminFetch }).catch(() => undefined);
    await settle();
    expect(toastError).not.toHaveBeenCalled();
    expect(client.getQueryState(AUTH_SESSION_KEY)?.isInvalidated).toBe(true);
  });
});
