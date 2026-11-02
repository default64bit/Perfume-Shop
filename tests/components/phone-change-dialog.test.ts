import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, ref } from "vue";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { createError, readBody } from "h3";
import { toast } from "vue-sonner";
import PhoneChangeDialog from "~/components/shop/PhoneChangeDialog.vue";
import { useSignInDialogStore } from "~/stores/sign-in-dialog";
import { axeViolations } from "./support/axe";

vi.mock("vue-sonner", async (importOriginal) => ({
  ...(await importOriginal<typeof import("vue-sonner")>()),
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

const CURRENT = "+989120000000";
let session: unknown = { loggedIn: true, user: { givenName: "Sara", familyName: null, isAdmin: false, permissions: [] } };
let onRequest: (body: Record<string, unknown>) => unknown;
let onVerify: (body: Record<string, unknown>) => unknown;
const requests: Record<string, unknown>[] = [];
const verifies: Record<string, unknown>[] = [];

registerEndpoint("/api/v1/auth/session", () => session);
registerEndpoint("/api/v1/me/phone-change/request", {
  method: "POST",
  handler: async (event) => {
    const body = (await readBody(event)) as Record<string, unknown>;
    requests.push(body);
    return onRequest(body);
  },
});
registerEndpoint("/api/v1/me/phone-change/verify", {
  method: "POST",
  handler: async (event) => {
    const body = (await readBody(event)) as Record<string, unknown>;
    verifies.push(body);
    return onVerify(body);
  },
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
  await new Promise((resolve) => setTimeout(resolve, 20));
  await flushPromises();
};
const mounted: Array<{ unmount: () => void }> = [];
let isOpen: ReturnType<typeof ref<boolean>>;
async function openDialog(locale: "fa" | "en", options: { desktop?: boolean } = {}) {
  setDesktop(options.desktop ?? true);
  await useNuxtApp().$i18n.setLocale(locale);
  document.documentElement.dir = locale === "fa" ? "rtl" : "ltr";
  isOpen = ref(false);
  const host = defineComponent({
    setup: () => () =>
      h("div", [
        h("button", { id: "change", type: "button", onClick: () => (isOpen.value = true) }, "Change"),
        h(PhoneChangeDialog, { open: isOpen.value, currentPhone: CURRENT, "onUpdate:open": (value: boolean) => (isOpen.value = value) }),
      ]),
  });
  const wrapper = await mountSuspended(host, { route: locale === "en" ? "/en/profile" : "/profile", attachTo: document.body });
  mounted.push(wrapper);
  const opener = document.getElementById("change")!;
  opener.focus();
  opener.click();
  await settle();
  return wrapper;
}

const content = () => document.querySelector<HTMLElement>('[data-slot="responsive-dialog"]');
const q = <T extends HTMLElement = HTMLElement>(selector: string) => content()?.querySelector<T>(selector) ?? null;
const text = () => content()?.textContent ?? "";
const phoneInput = () => q<HTMLInputElement>('input[name="phone"]')!;
const codeInput = () => q<HTMLInputElement>("input[autocomplete=one-time-code]")!;
async function typePhone(value: string) {
  const input = phoneInput();
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await settle();
}
async function typeCode(value: string) {
  const input = codeInput();
  input.value = value;
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await settle();
}
async function submit() {
  q<HTMLFormElement>("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  await settle();
}
const click = async (selector: string) => {
  q(selector)!.click();
  await settle();
};
const i18n = () => useNuxtApp().$i18n;

beforeEach(() => {
  requests.length = 0;
  verifies.length = 0;
  useNuxtApp().$queryClient.clear();
  useSignInDialogStore().close();
  session = { loggedIn: true, user: { givenName: "Sara", familyName: null, isAdmin: false, permissions: [] } };
  onRequest = () => ({ phone: "+989121112233", expiresIn: 120, resendIn: 30 });
  onVerify = () => ({ phone: "+989121112233" });
});
afterEach(async () => {
  vi.useRealTimers();
  isOpen.value = false;
  await settle();
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = "";
  document.documentElement.dir = "ltr";
  document.documentElement.classList.remove("dark");
  vi.unstubAllGlobals();
  vi.mocked(toast.success).mockClear();
});

describe.each(["en", "fa"] as const)("PhoneChangeDialog step one (%s)", (locale) => {
  it("asks for the new number in an LTR phone field, focused, with Send code off until it is valid", async () => {
    await openDialog(locale);
    expect(q("h2")!.textContent).toBe(i18n().t("profile.account.phoneChange.title"));
    expect(phoneInput().type).toBe("tel");
    expect(phoneInput().getAttribute("dir")).toBe("ltr");
    expect(phoneInput().getAttribute("autocomplete")).toBe("tel-national");
    expect(phoneInput().value).toBe("");
    expect(document.activeElement).toBe(phoneInput());
    expect(q("label")!.textContent).toBe(i18n().t("profile.account.phoneChange.label"));
    expect(q<HTMLButtonElement>('[data-slot="phone-change-send"]')!.disabled).toBe(true);
    await typePhone("0912 111");
    expect(q<HTMLButtonElement>('[data-slot="phone-change-send"]')!.disabled).toBe(true);
    await typePhone("0912 111 2233");
    expect(q<HTMLButtonElement>('[data-slot="phone-change-send"]')!.disabled).toBe(false);
  });

  it("re-renders what is typed in the locale's digits and sends the canonical number", async () => {
    await openDialog(locale);
    await typePhone("09121112233");
    expect(phoneInput().value).toBe(locale === "fa" ? "۰۹۱۲۱۱۱۲۲۳۳" : "09121112233");
    await typePhone("۰۹۱۲ ۱۱۱ ۲۲۳۳");
    await submit();
    expect(requests).toEqual([{ phone: "+989121112233", locale }]);
  });

  it("refuses the account's own number as soon as it is typed, in any format, and sends nothing", async () => {
    await openDialog(locale);
    for (const value of ["0912 000 0000", "+98 912 000 0000", "۰۹۱۲۰۰۰۰۰۰۰"]) {
      await typePhone(value);
      expect(q('[data-slot="text-field-error"]')!.textContent).toBe(i18n().t("profile.account.phoneChange.current"));
      expect(phoneInput().getAttribute("aria-invalid")).toBe("true");
      expect(q<HTMLButtonElement>('[data-slot="phone-change-send"]')!.disabled).toBe(true);
    }
    await submit();
    expect(requests).toHaveLength(0);
    await typePhone("0912 000 0001");
    expect(q('[data-slot="text-field-error"]')).toBeNull();
  });

  it("shows an invalid-number line only once the field is left, never while typing", async () => {
    await openDialog(locale);
    await typePhone("12345");
    expect(q('[data-slot="text-field-error"]')).toBeNull();
    phoneInput().dispatchEvent(new Event("blur"));
    await settle();
    expect(q('[data-slot="text-field-error"]')!.textContent).toBe(i18n().t("auth.signIn.phone.invalid"));
    expect(requests).toHaveLength(0);
  });

  it("tells an admin that their Telegram subscription is disconnected until verified again", async () => {
    session = { loggedIn: true, user: { givenName: "Admin", familyName: null, isAdmin: true, permissions: ["view-users"] } };
    await openDialog(locale);
    await vi.waitFor(() => expect(q('[data-slot="telegram-notice"]')).not.toBeNull());
    expect(q('[data-slot="telegram-notice"]')!.textContent!.trim()).toBe(i18n().t("profile.account.phoneChange.telegramNotice"));
  });

  it("does not show the Telegram notice to a shopper", async () => {
    await openDialog(locale);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(q('[data-slot="telegram-notice"]')).toBeNull();
  });

  it("is a centered dialog at lg and up", async () => {
    await openDialog(locale, { desktop: true });
    expect(content()!.getAttribute("data-mode")).toBe("dialog");
    expect(q('[data-slot="responsive-dialog-handle"]')).toBeNull();
    expect(phoneInput()).not.toBeNull();
  });

  it("is a bottom drawer below lg, with the same content", async () => {
    await openDialog(locale, { desktop: false });
    expect(content()!.getAttribute("data-mode")).toBe("drawer");
    expect(q('[data-slot="responsive-dialog-handle"]')).not.toBeNull();
    expect(phoneInput()).not.toBeNull();
    expect(q('[data-slot="phone-change-send"]')).not.toBeNull();
  });
});

describe.each(["en", "fa"] as const)("PhoneChangeDialog step two (%s)", (locale) => {
  async function toCodeStep(testCode?: string) {
    onRequest = () => ({ phone: "+989121112233", expiresIn: 120, resendIn: 30, ...(testCode ? { testCode } : {}) });
    await openDialog(locale);
    await typePhone("09121112233");
    await submit();
  }

  it("moves to the code boxes, names the number in the description and focuses the first box", async () => {
    await toCodeStep();
    expect(q("h2")!.textContent).toBe(i18n().t("profile.account.phoneChange.codeTitle"));
    expect(content()!.querySelector("[id^='reka-dialog-description']")?.textContent ?? text()).toContain(locale === "fa" ? "۰۹۱۲ ۱۱۱ ۲۲۳۳" : "0912 111 2233");
    expect(q('[data-slot="otp-field"]')!.getAttribute("dir")).toBe("ltr");
    expect(q('[data-slot="otp-box"]')).not.toBeNull();
    expect(phoneInput()).toBeNull();
    expect(document.activeElement).toBe(codeInput());
    expect(q('[data-slot="other-devices-note"]')!.textContent).toBe(i18n().t("profile.account.phoneChange.otherDevices"));
  });

  it("fills the code in test mode and says so, without submitting by itself", async () => {
    await toCodeStep("01234");
    expect(q('[data-slot="test-mode-notice"]')).not.toBeNull();
    expect(Array.from(content()!.querySelectorAll('[data-slot="otp-box"]'), (box) => box.textContent).join("").replace(/\s/g, "")).toBe(locale === "fa" ? "۰۱۲۳۴" : "01234");
    expect(verifies).toHaveLength(0);
  });

  it("keeps Change number off until five digits are typed, then verifies the number and the code and closes", async () => {
    await toCodeStep();
    expect(q<HTMLButtonElement>('[data-slot="phone-change-verify"]')!.disabled).toBe(true);
    await typeCode("۰۱۲۳۴");
    expect(q<HTMLButtonElement>('[data-slot="phone-change-verify"]')!.disabled).toBe(false);
    await submit();
    expect(verifies).toEqual([{ phone: "+989121112233", code: "01234" }]);
    expect(isOpen.value).toBe(false);
    expect(toast.success).toHaveBeenCalledWith(i18n().t("profile.account.phoneChange.success"));
  });

  it("counts down 30 seconds before the code can be sent again, then re-sends the same code", async () => {
    // Only the clock and the interval are faked, so the promises and the macrotask settle still run.
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    await toCodeStep();
    const resend = () => q<HTMLButtonElement>('[data-slot="phone-change-resend"]')!;
    expect(resend().disabled).toBe(true);
    expect(resend().textContent!.trim()).toBe(i18n().t("auth.signIn.code.resendIn", { seconds: locale === "fa" ? "۳۰" : "30" }));
    vi.advanceTimersByTime(10_000);
    await flushPromises();
    expect(resend().textContent).toContain(locale === "fa" ? "۲۰" : "20");
    vi.advanceTimersByTime(20_000);
    await flushPromises();
    expect(resend().disabled).toBe(false);
    expect(resend().textContent!.trim()).toBe(i18n().t("auth.signIn.code.resend"));
    vi.useRealTimers();
    resend().click();
    await settle();
    expect(requests).toHaveLength(2);
    expect(requests[1]).toEqual({ phone: "+989121112233", locale });
    expect(q('[data-slot="resent-notice"]')).not.toBeNull();
    expect(resend().disabled).toBe(true);
  });

  it("clears the boxes and says the code is wrong, keeping the dialog open and the number unchanged", async () => {
    onVerify = () => {
      throw fail(422, "otp_incorrect");
    };
    await toCodeStep();
    await typeCode("99999");
    await submit();
    expect(q('[data-slot="wrong-code"]')!.textContent).toBe(i18n().t("auth.signIn.code.wrong"));
    expect(codeInput().value).toBe("");
    expect(q('[data-slot="otp-box"]')!.getAttribute("aria-invalid")).toBe("true");
    expect(isOpen.value).toBe(true);
    await typeCode("1");
    expect(q('[data-slot="wrong-code"]')).toBeNull();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("shows the locked state after ten wrong codes and offers a new code", async () => {
    onVerify = () => {
      throw fail(422, "otp_attempts_exceeded");
    };
    await toCodeStep();
    await typeCode("99999");
    await submit();
    const state = q('[data-slot="phone-change-state"]')!;
    expect(state.getAttribute("data-state")).toBe("attempts");
    expect(state.textContent).toContain(i18n().t("auth.signIn.attempts.title"));
    onVerify = () => ({ phone: "+989121112233" });
    await click('[data-slot="phone-change-new-code"]');
    expect(requests).toHaveLength(2);
    expect(q('[data-slot="otp-box"]')).not.toBeNull();
  });

  it("shows the expired state when the server says so, and a new code returns to the code step", async () => {
    onVerify = () => {
      throw fail(422, "otp_expired");
    };
    await toCodeStep();
    await typeCode("12345");
    await submit();
    expect(q('[data-slot="phone-change-state"]')!.getAttribute("data-state")).toBe("expired");
    expect(q('[data-slot="phone-change-new-code"]')!.textContent!.trim()).toBe(i18n().t("auth.signIn.expired.cta"));
    await click('[data-slot="phone-change-new-code"]');
    expect(q('[data-slot="otp-box"]')).not.toBeNull();
    expect(requests.at(-1)).toEqual({ phone: "+989121112233", locale });
  });

  it("switches to the expired state by itself when the two minutes pass", async () => {
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "Date"] });
    await toCodeStep();
    vi.advanceTimersByTime(119_000);
    await flushPromises();
    expect(q('[data-slot="otp-box"]')).not.toBeNull();
    vi.advanceTimersByTime(2_000);
    await flushPromises();
    expect(q('[data-slot="phone-change-state"]')!.getAttribute("data-state")).toBe("expired");
  });

  it("reports a number held by another account only after the right code, and offers another number", async () => {
    // The request answered exactly as for any other number (see toCodeStep): nothing was said before.
    onVerify = () => {
      throw fail(409, "phone_in_use");
    };
    await toCodeStep();
    expect(text()).not.toContain(i18n().t("profile.account.phoneChange.inUse.title"));
    await typeCode("12345");
    await submit();
    const state = q('[data-slot="phone-change-state"]')!;
    expect(state.getAttribute("data-state")).toBe("in_use");
    expect(state.textContent).toContain(i18n().t("profile.account.phoneChange.inUse.title"));
    expect(isOpen.value).toBe(true);
    await click('[data-slot="phone-change-different"]');
    expect(phoneInput().value).toBe("");
    expect(requests).toHaveLength(1);
  });

  it("goes back to the phone step from 'use a different number', emptying the field", async () => {
    await toCodeStep();
    await click('[data-slot="phone-change-different"]');
    expect(phoneInput().value).toBe("");
    expect(requests).toHaveLength(1);
  });
});

describe.each(["en", "fa"] as const)("PhoneChangeDialog failures (%s)", (locale) => {
  const sendNumber = async () => {
    await openDialog(locale);
    await typePhone("09121112233");
    await submit();
  };

  it("shows the rate limit in minutes on the phone step and disables Send code", async () => {
    onRequest = () => {
      throw fail(429, "otp_rate_limited", { retryAfter: 600 });
    };
    await sendNumber();
    expect(q('[data-slot="text-field-error"]')!.textContent).toBe(i18n().t("auth.signIn.phone.rateLimited", { minutes: locale === "fa" ? "۱۰" : "10" }));
    expect(q<HTMLButtonElement>('[data-slot="phone-change-send"]')!.disabled).toBe(true);
  });

  it("treats 'resend too soon' as a code still on its way: the code step with the countdown synced", async () => {
    onRequest = () => {
      throw fail(429, "otp_resend_too_soon", { retryAfter: 12 });
    };
    await sendNumber();
    expect(q('[data-slot="otp-box"]')).not.toBeNull();
    expect(q('[data-slot="phone-change-resend"]')!.textContent).toContain(locale === "fa" ? "۱۲" : "12");
  });

  it.each([
    [503, "sms_unavailable", "auth.signIn.errors.sms"],
    [500, "internal_error", "auth.signIn.errors.generic"],
    [403, "csrf_rejected", "auth.signIn.errors.generic"],
  ])("shows a transport error for %s %s inline and keeps the number", async (status, code, key) => {
    onRequest = () => {
      throw fail(status, code);
    };
    await sendNumber();
    expect(q('[role="alert"]')!.textContent).toBe(i18n().t(key));
    expect(phoneInput().value).not.toBe("");
    expect(isOpen.value).toBe(true);
    expect(q<HTMLButtonElement>('[data-slot="phone-change-send"]')!.disabled).toBe(false);
  });

  it("keeps the typed code on a transport failure at verification", async () => {
    onVerify = () => {
      throw fail(500, "internal_error");
    };
    await sendNumber();
    await typeCode("12345");
    await submit();
    expect(q('[role="alert"]')!.textContent).toBe(i18n().t("auth.signIn.errors.generic"));
    expect(codeInput().value).toBe("12345");
    expect(isOpen.value).toBe(true);
  });

  it.each(["request", "verify"] as const)("closes and reopens sign-in with the profile as the intent when %s answers 401", async (where) => {
    const ended = () => {
      throw fail(401, "unauthenticated");
    };
    if (where === "request") onRequest = ended;
    else onVerify = ended;
    await sendNumber();
    if (where === "verify") {
      await typeCode("12345");
      await submit();
    }
    expect(isOpen.value).toBe(false);
    const dialog = useSignInDialogStore();
    expect(dialog.isOpen).toBe(true);
    expect(dialog.intent).toMatchObject({ kind: "account", returnPath: locale === "en" ? "/en/profile" : "/profile" });
    expect(useNuxtApp().$queryClient.getQueryData(["auth", "session"])).toEqual({ loggedIn: false });
  });
});

describe("PhoneChangeDialog closing", () => {
  it("closes with Escape without changing anything, and a reopened dialog starts again at the phone step", async () => {
    await openDialog("en");
    await typePhone("09121112233");
    await submit();
    expect(q('[data-slot="otp-box"]')).not.toBeNull();
    content()!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await settle();
    expect(isOpen.value).toBe(false);
    expect(content()).toBeNull();
    expect(verifies).toHaveLength(0);
    isOpen.value = true;
    await settle();
    expect(phoneInput().value).toBe("");
    expect(q('[data-slot="otp-box"]')).toBeNull();
  });

  it("closes with the close button, named in the locale, and returns focus to the button that opened it", async () => {
    await openDialog("fa");
    expect(q('[data-slot="responsive-dialog-close"]')!.getAttribute("aria-label")).toBe("بستن");
    q('[data-slot="responsive-dialog-close"]')!.click();
    await settle();
    expect(content()).toBeNull();
    expect(document.activeElement).toBe(document.getElementById("change"));
  });
});

describe.each(["ltr", "rtl"] as const)("PhoneChangeDialog accessibility (%s)", (dir) => {
  const locale = dir === "ltr" ? "en" : "fa";
  it.each([false, true])("has no axe violations in any step (dark=%s)", async (dark) => {
    document.documentElement.classList.toggle("dark", dark);
    await openDialog(locale);
    expect(await axeViolations(content()!), "step one").toEqual([]);
    await typePhone("0912 000 0000");
    expect(await axeViolations(content()!)).toEqual([]);
    await typePhone("09121112233");
    await submit();
    expect(await axeViolations(content()!)).toEqual([]);
    onVerify = () => {
      throw fail(422, "otp_incorrect");
    };
    await typeCode("99999");
    await submit();
    expect(await axeViolations(content()!)).toEqual([]);
    onVerify = () => {
      throw fail(409, "phone_in_use");
    };
    await typeCode("12345");
    await submit();
    expect(await axeViolations(content()!)).toEqual([]);
  });
});
