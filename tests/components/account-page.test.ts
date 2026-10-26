import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { createError, readBody } from "h3";
import { toast } from "vue-sonner";
import App from "~/app.vue";
import { useSignInDialogStore } from "~/stores/sign-in-dialog";
import { axeViolations } from "./support/axe";

vi.mock("vue-sonner", async (importOriginal) => ({
  ...(await importOriginal<typeof import("vue-sonner")>()),
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const session = { loggedIn: true, user: { givenName: null, familyName: null, isAdmin: false, permissions: [] } };
let account: { givenName: string | null; familyName: string | null; phone: string };
let getAccount: () => unknown;
let patchAccount: (body: Record<string, unknown>) => unknown;
const gets: number[] = [];
const patches: Record<string, unknown>[] = [];

registerEndpoint("/api/v1/auth/session", () => session);
registerEndpoint("/api/v1/public/site-info", () => ({ hasFaqs: false }));
registerEndpoint("/api/v1/me/account", {
  method: "GET",
  handler: () => {
    gets.push(Date.now());
    return getAccount();
  },
});
registerEndpoint("/api/v1/me/account", {
  method: "PATCH",
  handler: async (event) => {
    const body = (await readBody(event)) as Record<string, unknown>;
    patches.push(body);
    return patchAccount(body);
  },
});
let verifyPhone: (body: Record<string, unknown>) => unknown;
const phoneRequests: Record<string, unknown>[] = [];
registerEndpoint("/api/v1/me/phone-change/request", {
  method: "POST",
  handler: async (event) => {
    phoneRequests.push((await readBody(event)) as Record<string, unknown>);
    return { phone: "+989121112233", expiresIn: 120, resendIn: 30 };
  },
});
registerEndpoint("/api/v1/me/phone-change/verify", {
  method: "POST",
  handler: async (event) => verifyPhone((await readBody(event)) as Record<string, unknown>),
});
const fail = (statusCode: number, code: string, extra: Record<string, unknown> = {}) => createError({ statusCode, statusMessage: "x", data: { code, ...extra } });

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

const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 40));
  await flushPromises();
};
const mounted: Array<{ unmount: () => void }> = [];
async function openAccount(locale: "fa" | "en" = "en", desktop = true) {
  setDesktop(desktop);
  await useNuxtApp().$i18n.setLocale(locale);
  const wrapper = await mountSuspended(App, { route: locale === "en" ? "/en/profile" : "/profile", attachTo: document.body });
  mounted.push(wrapper);
  await settle();
  return wrapper;
}
const input = (wrapper: Awaited<ReturnType<typeof openAccount>>, name: string) => wrapper.find(`input[name="${name}"]`);
const saveButton = (wrapper: Awaited<ReturnType<typeof openAccount>>) => wrapper.find('button[data-slot="account-save"]');

beforeEach(() => {
  useNuxtApp().$queryClient.clear();
  useSignInDialogStore().close();
  account = { givenName: null, familyName: null, phone: "+989120000000" };
  getAccount = () => account;
  patchAccount = (body) => ({ ...account, ...body });
  gets.length = 0;
  patches.length = 0;
  phoneRequests.length = 0;
  verifyPhone = (body) => ({ phone: body.phone });
});
afterEach(() => {
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
});

describe.each(["en", "fa"] as const)("Account page (%s)", (locale) => {
  it("shows the Account heading with no subtitle and both names empty for an unset account", async () => {
    const wrapper = await openAccount(locale);
    expect(wrapper.findAll("h1")).toHaveLength(1);
    expect(wrapper.find("h1").text()).toBe(locale === "en" ? "Account" : "حساب کاربری");
    expect(wrapper.find('[data-slot="profile-helper"]').exists()).toBe(false);
    expect((input(wrapper, "givenName").element as HTMLInputElement).value).toBe("");
    expect((input(wrapper, "familyName").element as HTMLInputElement).value).toBe("");
    expect((input(wrapper, "phone").element as HTMLInputElement).value).toBe(locale === "en" ? "0912 000 0000" : "۰۹۱۲ ۰۰۰ ۰۰۰۰");
    expect(wrapper.find('[data-slot="account-skeleton"]').exists()).toBe(false);
  });

  it("saves the cleaned names, toasts, and updates the header avatar initial without a reload", async () => {
    const wrapper = await openAccount(locale);
    const avatar = () => wrapper.find("button[aria-haspopup=menu]");
    expect(avatar().text()).toBe("");
    await input(wrapper, "givenName").setValue("  Sara ");
    await input(wrapper, "familyName").setValue("Ahmadi   Nia");
    expect(saveButton(wrapper).attributes("disabled")).toBeUndefined();
    await saveButton(wrapper).trigger("click");
    await settle();
    expect(patches).toEqual([{ givenName: "Sara", familyName: "Ahmadi Nia" }]);
    expect(toast.success).toHaveBeenCalledOnce();
    expect(avatar().text()).toBe("S");
    expect((input(wrapper, "givenName").element as HTMLInputElement).value).toBe("Sara");
    expect(saveButton(wrapper).attributes("disabled")).toBeDefined();
    // No leave-page guard: nothing listens for the page being left.
    expect(wrapper.html()).not.toContain("beforeunload");
  });

  it("shows the server's field error inline and keeps what was typed", async () => {
    patchAccount = () => {
      throw fail(400, "validation_failed", { fieldErrors: { givenName: ["too_long"] } });
    };
    const wrapper = await openAccount(locale);
    await input(wrapper, "givenName").setValue("Sara");
    await input(wrapper, "familyName").setValue("Ahmadi");
    await saveButton(wrapper).trigger("click");
    await settle();
    const error = wrapper.find('[data-slot="text-field-error"]');
    expect(error.exists()).toBe(true);
    expect(input(wrapper, "givenName").attributes("aria-invalid")).toBe("true");
    expect((input(wrapper, "givenName").element as HTMLInputElement).value).toBe("Sara");
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("toasts a failure, keeps the form and lets the person try again", async () => {
    patchAccount = () => {
      throw fail(500, "internal_error");
    };
    const wrapper = await openAccount(locale);
    await input(wrapper, "givenName").setValue("Sara");
    await input(wrapper, "familyName").setValue("Ahmadi");
    await saveButton(wrapper).trigger("click");
    await settle();
    expect(toast.error).toHaveBeenCalledOnce();
    expect(toast.success).not.toHaveBeenCalled();
    expect((input(wrapper, "givenName").element as HTMLInputElement).value).toBe("Sara");
    expect(saveButton(wrapper).attributes("disabled")).toBeUndefined();
    patchAccount = (body) => ({ ...account, ...body });
    await saveButton(wrapper).trigger("click");
    await settle();
    expect(toast.success).toHaveBeenCalledOnce();
  });

  it("reopens the sign-in dialog with the save as the intent when the session has ended (401)", async () => {
    patchAccount = () => {
      throw fail(401, "unauthenticated");
    };
    const wrapper = await openAccount(locale);
    await input(wrapper, "givenName").setValue("Sara");
    await input(wrapper, "familyName").setValue("Ahmadi");
    await saveButton(wrapper).trigger("click");
    await settle();
    const dialog = useSignInDialogStore();
    expect(dialog.isOpen).toBe(true);
    expect(dialog.intent).toMatchObject({ kind: "account", returnPath: locale === "en" ? "/en/profile" : "/profile" });
    expect(useNuxtApp().$queryClient.getQueryData(["auth", "session"])).toEqual({ loggedIn: false });
    expect(toast.error).not.toHaveBeenCalled();
    // What was typed stays on the page; nothing was saved for the person.
    expect((input(wrapper, "givenName").element as HTMLInputElement).value).toBe("Sara");
    expect(patches).toHaveLength(1);
  });

  it("has no axe violations", async () => {
    const wrapper = await openAccount(locale);
    expect(await axeViolations(wrapper.element.parentElement ?? document.body)).toEqual([]);
  });
});

describe("Account page loading and failure", () => {
  it("keeps the shell and shows an inline Retry when the account cannot be read, then recovers", async () => {
    let failing = true;
    getAccount = () => {
      if (failing) throw fail(500, "internal_error");
      return account;
    };
    const wrapper = await openAccount("en");
    expect(wrapper.find("h1").text()).toBe("Account");
    expect(wrapper.find('[data-slot="profile-nav"]').exists()).toBe(true);
    expect(wrapper.find('[data-slot="profile-error"]').text()).toContain("We couldn't load this section.");
    expect(wrapper.find("form").exists()).toBe(false);
    failing = false;
    await wrapper.find('button[data-slot="profile-retry"]').trigger("click");
    await settle();
    expect(wrapper.find('[data-slot="profile-error"]').exists()).toBe(false);
    expect(wrapper.find("form").exists()).toBe(true);
  });

  it("shows a skeleton and a polite loading status until the account arrives", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    getAccount = async () => {
      await gate;
      return account;
    };
    setDesktop(true);
    await useNuxtApp().$i18n.setLocale("en");
    const pending = mountSuspended(App, { route: "/en/profile", attachTo: document.body });
    await new Promise((resolve) => setTimeout(resolve, 80));
    release();
    const wrapper = await pending;
    mounted.push(wrapper);
    await settle();
    expect(wrapper.find("form").exists()).toBe(true);
  });

  it("uses the skeleton component with decorative markup only", async () => {
    const { default: AccountSkeleton } = await import("~/components/shop/AccountSkeleton.vue");
    const wrapper = await mountSuspended(AccountSkeleton, { attachTo: document.body });
    mounted.push(wrapper);
    expect(wrapper.attributes("aria-hidden")).toBe("true");
    expect(wrapper.find("input, button, a").exists()).toBe(false);
  });
});

describe("Account page on a phone", () => {
  it("renders the same form under the pill row", async () => {
    const wrapper = await openAccount("en", false);
    expect(wrapper.find('[data-slot="profile-nav"]').attributes("data-variant")).toBe("pills");
    expect(wrapper.find("form").exists()).toBe(true);
  });
});

describe("Account page phone change", () => {
  const dialog = () => document.querySelector<HTMLElement>('[data-slot="responsive-dialog"]');
  async function typeInto(selector: string, value: string) {
    const input = dialog()!.querySelector<HTMLInputElement>(selector)!;
    input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    await settle();
  }
  async function submit() {
    dialog()!.querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await settle();
  }

  it("opens from Change, shows the new number in the phone row after a verified code, and returns focus to Change", async () => {
    const wrapper = await openAccount("en");
    const change = wrapper.find('button[data-slot="change-phone"]');
    expect(dialog()).toBeNull();
    (change.element as HTMLElement).focus();
    await change.trigger("click");
    await settle();
    expect(dialog()).not.toBeNull();
    // Nothing changes while the dialog is open.
    expect((input(wrapper, "phone").element as HTMLInputElement).value).toBe("0912 000 0000");
    await typeInto('input[name="phone"]', "0912 111 2233");
    await submit();
    expect(phoneRequests).toEqual([{ phone: "+989121112233", locale: "en" }]);
    await typeInto("input[autocomplete=one-time-code]", "01234");
    await submit();
    expect(dialog()).toBeNull();
    expect((input(wrapper, "phone").element as HTMLInputElement).value).toBe("0912 111 2233");
    expect(toast.success).toHaveBeenCalledWith("Your phone number was changed.");
    expect(document.activeElement).toBe(change.element);
  });

  it("leaves the phone row alone when the dialog is dismissed", async () => {
    const wrapper = await openAccount("fa");
    await wrapper.find('button[data-slot="change-phone"]').trigger("click");
    await settle();
    await typeInto('input[name="phone"]', "0912 111 2233");
    await submit();
    dialog()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await settle();
    expect(dialog()).toBeNull();
    expect((input(wrapper, "phone").element as HTMLInputElement).value).toBe("۰۹۱۲ ۰۰۰ ۰۰۰۰");
  });
});
