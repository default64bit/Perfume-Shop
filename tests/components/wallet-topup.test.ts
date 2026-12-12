import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defineComponent, h, ref } from "vue";
import { flushPromises } from "@vue/test-utils";
import { mockNuxtImport, mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { createError, readBody } from "h3";
import App from "~/app.vue";
import WalletTopupDialog from "~/components/shop/WalletTopupDialog.vue";
import type { PendingTopup, WalletResponse } from "~~/shared/schemas/wallet";
import type { TopupOutcome } from "~~/shared/schemas/topup";
import { axeViolations } from "./support/axe";

// Add balance, Continue payment and the return result on the Wallet page (wallet spec "The top-up
// lifecycle"; Figma `Profile / Add balance` 121:5212), in LTR and RTL.
const { navigateToMock } = vi.hoisted(() => ({ navigateToMock: vi.fn(async () => undefined) }));
mockNuxtImport("navigateTo", () => navigateToMock);

const LIMITS = { minToman: 1000, maxToman: 100_000_000 };
const ID = "0190a000-0000-7000-8000-0000000000a1";
const OTHER = "0190a000-0000-7000-8000-0000000000a2";
let wallet: WalletResponse;
let onCreate: (body: Record<string, unknown>) => unknown;
let onContinue: (id: string) => unknown;
let onResult: (id: string) => unknown;
const creates: Record<string, unknown>[] = [];
const continues: string[] = [];
const results: string[] = [];
const walletCalls: number[] = [];

registerEndpoint("/api/v1/auth/session", () => ({ loggedIn: true, user: { givenName: "Sara", familyName: null, isAdmin: false, permissions: [] } }));
registerEndpoint("/api/v1/public/site-info", () => ({ hasFaqs: false }));
registerEndpoint("/api/v1/me/wallet", () => {
  walletCalls.push(Date.now());
  return wallet;
});
registerEndpoint("/api/v1/me/wallet/transactions", () => ({ items: [], nextCursor: null }));
registerEndpoint("/api/v1/me/wallet/topups", {
  method: "POST",
  handler: async (event) => {
    const body = (await readBody(event)) as Record<string, unknown>;
    creates.push(body);
    return onCreate(body);
  },
});
for (const id of [ID, OTHER]) {
  registerEndpoint(`/api/v1/me/wallet/topups/${id}/redirect`, {
    method: "POST",
    handler: () => {
      continues.push(id);
      return onContinue(id);
    },
  });
  registerEndpoint(`/api/v1/me/wallet/topups/${id}`, {
    method: "GET",
    handler: () => {
      results.push(id);
      return onResult(id);
    },
  });
}
const fail = (statusCode: number, code: string, extra: Record<string, unknown> = {}) => createError({ statusCode, statusMessage: "x", data: { code, ...extra } });

function setDesktop(matches: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: matches && query.includes("min-width: 1024px"), media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false }));
}
const settle = async () => {
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 40));
  await flushPromises();
};
const mounted: Array<{ unmount: () => void }> = [];
const i18n = () => useNuxtApp().$i18n;
const digitsOf = (text: string, locale: "fa" | "en") => (locale === "fa" ? text.replace(/\d/g, (d) => "۰۱۲۳۴۵۶۷۸۹"[Number(d)]!).replaceAll(",", "٬") : text);
const pending = (overrides: Partial<PendingTopup> = {}): PendingTopup => ({ id: ID, amountToman: 250_000, state: "waiting", deadlineAt: new Date(Date.UTC(2026, 9, 23, 12, 30)).toISOString(), canContinue: true, ...overrides });
const balance = (topups: PendingTopup[] = []): WalletResponse => ({ postedBalanceToman: 500_000, heldToman: 0, availableToman: 500_000, pendingTopups: topups, topupLimits: LIMITS });

async function openWallet(locale: "fa" | "en", search = "", desktop = true) {
  setDesktop(desktop);
  await useNuxtApp().$i18n.setLocale(locale);
  document.documentElement.dir = locale === "fa" ? "rtl" : "ltr";
  const wrapper = await mountSuspended(App, { route: `${locale === "en" ? "/en" : ""}/profile/wallet${search}`, attachTo: document.body });
  mounted.push(wrapper);
  await settle();
  return wrapper;
}
type Wrapper = Awaited<ReturnType<typeof openWallet>>;
const dialog = () => document.querySelector<HTMLElement>('[data-slot="responsive-dialog"]');
const q = <T extends HTMLElement = HTMLElement>(selector: string) => dialog()?.querySelector<T>(selector) ?? null;
const amountField = () => q<HTMLInputElement>('[name="amount"]')!;
async function openAddBalance(wrapper: Wrapper) {
  await wrapper.find('[data-slot="wallet-add-balance"]').trigger("click");
  await settle();
}
async function typeAmount(value: string) {
  const el = amountField();
  el.focus();
  el.value = value;
  el.dispatchEvent(new Event("input", { bubbles: true }));
  await settle();
}
async function submit() {
  q<HTMLFormElement>("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  await settle();
}
const fieldError = () => q('[data-slot="text-field-error"]')?.textContent ?? null;
const formError = () => q('[data-slot="wallet-topup-error"]');

beforeEach(() => {
  useNuxtApp().$queryClient.clear();
  wallet = balance();
  creates.length = 0;
  continues.length = 0;
  results.length = 0;
  walletCalls.length = 0;
  navigateToMock.mockClear();
  onCreate = () => ({ id: ID, redirectUrl: "https://gateway.test/StartPay/A0001" });
  onContinue = () => ({ redirectUrl: "https://gateway.test/StartPay/A0002" });
  onResult = (id) => ({ id, amountToman: 250_000, outcome: "succeeded" satisfies TopupOutcome });
});
afterEach(async () => {
  await settle();
  mounted.splice(0).forEach((wrapper) => wrapper.unmount());
  document.body.innerHTML = "";
  document.documentElement.dir = "ltr";
  vi.unstubAllGlobals();
});

describe.each(["en", "fa"] as const)("Add balance dialog (%s)", (locale) => {
  it("shows the title, the note, one Amount field with its limits and Continue to payment, and no preset chips", async () => {
    const wrapper = await openWallet(locale);
    await openAddBalance(wrapper);
    expect(q("h2")!.textContent).toBe(i18n().t("profile.wallet.topup.title"));
    expect(q('[data-slot="responsive-dialog-body"]')!.parentElement!.querySelector("p")!.textContent).toBe(i18n().t("profile.wallet.topup.description"));
    expect([...dialog()!.querySelectorAll("label")].map((label) => label.textContent)).toEqual([i18n().t("profile.wallet.topup.amountLabel")]);
    expect(amountField().getAttribute("dir")).toBe("ltr");
    expect(amountField().getAttribute("inputmode")).toBe("numeric");
    expect(q('[data-slot="text-field-helper"]')!.textContent).toContain(digitsOf("1,000", locale));
    expect(q('[data-slot="text-field-helper"]')!.textContent).toContain(digitsOf("100,000,000", locale));
    expect([...dialog()!.querySelectorAll("button")].map((button) => button.getAttribute("data-slot") ?? "close")).toEqual(["responsive-dialog-close", "wallet-topup-continue"]);
    expect(q('[data-slot="wallet-topup-continue"]')!.textContent!.trim()).toBe(i18n().t("profile.wallet.topup.continue"));
    expect(document.activeElement).toBe(amountField());
  });

  it("uses the limits the wallet read reports", async () => {
    wallet = { ...balance(), topupLimits: { minToman: 1_000, maxToman: 50_000 } };
    const wrapper = await openWallet(locale);
    await openAddBalance(wrapper);
    expect(q('[data-slot="text-field-helper"]')!.textContent).toContain(digitsOf("1,000", locale));
    expect(q('[data-slot="text-field-helper"]')!.textContent).toContain(digitsOf("50,000", locale));
    for (const small of ["1", "50", "999"]) {
      await typeAmount(small);
      await submit();
      expect(fieldError()).toContain(digitsOf("1,000", locale));
    }
    await typeAmount("0");
    await submit();
    expect(fieldError()).toBe(i18n().t("profile.wallet.topup.errors.required"));
    await typeAmount("50001");
    await submit();
    expect(fieldError()).toContain(digitsOf("50,000", locale));
    expect(creates).toEqual([]);
    await typeAmount("50000");
    await submit();
    expect(creates).toEqual([{ amountToman: 50_000, locale }]);
  });

  it("is a centered dialog at lg and up and a bottom drawer below", async () => {
    let wrapper = await openWallet(locale, "", true);
    await openAddBalance(wrapper);
    expect(dialog()!.getAttribute("data-mode")).toBe("dialog");
    mounted.splice(0).forEach((w) => w.unmount());
    document.body.innerHTML = "";
    wrapper = await openWallet(locale, "", false);
    await openAddBalance(wrapper);
    expect(dialog()!.getAttribute("data-mode")).toBe("drawer");
    expect(q('[data-slot="wallet-topup-continue"]')).not.toBeNull();
  });

  it.each([
    ["150000", "150,000"],
    ["1500000", "1,500,000"],
    ["۱۵۰۰۰۰", "150,000"],
    ["12abc34", "1,234"],
  ])("formats %s live as %s in the locale's digits", async (typed, grouped) => {
    const wrapper = await openWallet(locale);
    await openAddBalance(wrapper);
    await typeAmount(typed);
    expect(amountField().value).toBe(digitsOf(grouped, locale));
  });

  it("clears the field when nothing numeric is typed", async () => {
    const wrapper = await openWallet(locale);
    await openAddBalance(wrapper);
    await typeAmount("abc");
    expect(amountField().value).toBe("");
  });

  it("asks for an amount, then names the limit that was missed, inline and without sending anything", async () => {
    const wrapper = await openWallet(locale);
    await openAddBalance(wrapper);
    await submit();
    expect(fieldError()).toBe(i18n().t("profile.wallet.topup.errors.required"));
    expect(amountField().getAttribute("aria-invalid")).toBe("true");
    await typeAmount("999");
    await submit();
    expect(fieldError()).toBe(i18n().t("profile.wallet.topup.errors.tooSmall", { min: digitsOf("1,000", locale) }));
    await typeAmount("100000001");
    expect(fieldError()).toBe(i18n().t("profile.wallet.topup.errors.tooLarge", { max: digitsOf("100,000,000", locale) }));
    expect(creates).toEqual([]);
    expect(navigateToMock).not.toHaveBeenCalled();
  });

  it("starts the top-up with the integer amount and the locale, shows the submitting state and navigates to the bank", async () => {
    const wrapper = await openWallet(locale);
    await openAddBalance(wrapper);
    await typeAmount("150000");
    onCreate = async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
      return { id: ID, redirectUrl: "https://gateway.test/StartPay/A0001" };
    };
    q<HTMLFormElement>("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await flushPromises();
    expect(q('[data-slot="wallet-topup-continue"]')!.hasAttribute("disabled") || q('[data-slot="wallet-topup-continue"]')!.getAttribute("aria-busy") === "true" || q("form")!.getAttribute("aria-busy") === "true").toBe(true);
    expect(amountField().hasAttribute("readonly")).toBe(true);
    await new Promise((resolve) => setTimeout(resolve, 150));
    await settle();
    expect(creates).toEqual([{ amountToman: 150_000, locale }]);
    expect(navigateToMock).toHaveBeenCalledWith("https://gateway.test/StartPay/A0001", { external: true });
    // Still submitting: the browser is on its way to the bank.
    expect(amountField().hasAttribute("readonly")).toBe(true);
  });

  it("sends a double submit once", async () => {
    const wrapper = await openWallet(locale);
    await openAddBalance(wrapper);
    await typeAmount("5000");
    q<HTMLFormElement>("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    q<HTMLFormElement>("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    await settle();
    expect(creates).toHaveLength(1);
  });

  it.each([
    [409, "topup_open_limit", {}, "open_limit"],
    [429, "topup_rate_limited", { retryAfter: 1800 }, "rate_limited"],
    [502, "payment_start_failed", {}, "start_failed"],
    [503, "payment_unavailable", {}, "start_failed"],
    [500, "internal_error", {}, "failed"],
  ])("shows the %s %s refusal inline and lets the shopper try again", async (status, code, extra, key) => {
    const wrapper = await openWallet(locale);
    await openAddBalance(wrapper);
    await typeAmount("5000");
    onCreate = () => {
      throw fail(status, code, extra);
    };
    await submit();
    expect(formError()!.getAttribute("role")).toBe("alert");
    expect(formError()!.getAttribute("data-error")).toBe(key);
    const text = formError()!.textContent!;
    if (key === "start_failed") expect(text).toBe(i18n().t("profile.wallet.topup.errors.startFailed"));
    if (key === "open_limit") expect(text).toContain(digitsOf("3", locale));
    if (key === "rate_limited") expect(text).toContain(digitsOf("30", locale));
    expect(navigateToMock).not.toHaveBeenCalled();
    expect(amountField().hasAttribute("readonly")).toBe(false);
    expect(amountField().value).toBe(digitsOf("5,000", locale));
    // Typing clears the message, and a second attempt goes through.
    onCreate = () => ({ id: ID, redirectUrl: "https://gateway.test/StartPay/A0003" });
    await typeAmount("6000");
    expect(formError()).toBeNull();
    await submit();
    expect(navigateToMock).toHaveBeenCalledWith("https://gateway.test/StartPay/A0003", { external: true });
  });

  it("shows a server-side limit refusal on the field", async () => {
    const wrapper = await openWallet(locale);
    await openAddBalance(wrapper);
    await typeAmount("5000");
    onCreate = () => {
      throw fail(400, "validation_failed", { fieldErrors: { amountToman: ["too_large"] } });
    };
    await submit();
    expect(fieldError()).toBe(i18n().t("profile.wallet.topup.errors.tooLarge", { max: digitsOf("100,000,000", locale) }));
  });

  it("forgets what was typed when it is closed with Esc and reopened", async () => {
    const wrapper = await openWallet(locale);
    await openAddBalance(wrapper);
    await typeAmount("5000");
    await submit().catch(() => undefined);
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    amountField().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await settle();
    expect(dialog()).toBeNull();
    await openAddBalance(wrapper);
    expect(amountField().value).toBe("");
    expect(fieldError()).toBeNull();
  });

  it("has no axe violations, empty and with an error", async () => {
    const wrapper = await openWallet(locale);
    await openAddBalance(wrapper);
    expect(await axeViolations(dialog()!)).toEqual([]);
    await submit();
    expect(fieldError()).not.toBeNull();
    expect(await axeViolations(dialog()!)).toEqual([]);
  });
});

describe("the dialog on its own", () => {
  it("does nothing until the limits allow it and never creates anything on open", async () => {
    setDesktop(true);
    const open = ref(true);
    const host = defineComponent({ setup: () => () => h(WalletTopupDialog, { open: open.value, limits: LIMITS, "onUpdate:open": (value: boolean) => (open.value = value) }) });
    mounted.push(await mountSuspended(host, { route: "/en/profile/wallet", attachTo: document.body }));
    await settle();
    expect(dialog()).not.toBeNull();
    expect(creates).toEqual([]);
  });
});

describe.each(["en", "fa"] as const)("Continue payment on pending rows (%s)", (locale) => {
  const rowsOf = (wrapper: Wrapper) => wrapper.findAll('[data-slot="pending-topup"]');

  it("offers Continue payment on a waiting row that allows it, with the amount in its name, and not on others", async () => {
    wallet = balance([pending(), pending({ id: OTHER, amountToman: 100_000, canContinue: false }), pending({ id: "0190a000-0000-7000-8000-0000000000a3", state: "under_review", canContinue: false })]);
    const wrapper = await openWallet(locale);
    const rows = rowsOf(wrapper);
    expect(rows).toHaveLength(3);
    const button = rows[0]!.find('[data-slot="pending-continue"]');
    expect(button.exists()).toBe(true);
    expect(button.text()).toBe(i18n().t("profile.wallet.continue.action"));
    expect(button.attributes("aria-label")).toBe(i18n().t("profile.wallet.continue.label", { amount: digitsOf("250,000", locale) }));
    expect(rows[1]!.find('[data-slot="pending-continue"]').exists()).toBe(false);
    expect(rows[2]!.find('[data-slot="pending-continue"]').exists()).toBe(false);
    expect(rows[0]!.find('[data-slot="pending-time"]').text()).toContain(i18n().t("profile.wallet.pending.until", { time: "" }).trim().split(" ")[0]!);
  });

  it("continues the payment and navigates to the new bank address", async () => {
    wallet = balance([pending()]);
    const wrapper = await openWallet(locale);
    await wrapper.find('[data-slot="pending-continue"]').trigger("click");
    await settle();
    expect(continues).toEqual([ID]);
    expect(navigateToMock).toHaveBeenCalledWith("https://gateway.test/StartPay/A0002", { external: true });
    expect(wrapper.find('[data-slot="pending-error"]').exists()).toBe(false);
  });

  it("sends one request even when clicked twice, and keeps the other rows' buttons off while it works", async () => {
    wallet = balance([pending(), pending({ id: OTHER, amountToman: 100_000 })]);
    onContinue = async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
      return { redirectUrl: "https://gateway.test/StartPay/A0002" };
    };
    const wrapper = await openWallet(locale);
    const buttons = wrapper.findAll('[data-slot="pending-continue"]');
    await buttons[0]!.trigger("click");
    await buttons[0]!.trigger("click");
    await buttons[1]!.trigger("click");
    await settle();
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(continues).toEqual([ID]);
  });

  it.each([
    [502, "payment_start_failed", "start_failed"],
    [503, "payment_unavailable", "unavailable"],
    [500, "internal_error", "failed"],
  ])("shows %s %s on that row only and lets the shopper retry", async (status, code, key) => {
    wallet = balance([pending(), pending({ id: OTHER, amountToman: 100_000 })]);
    onContinue = () => {
      throw fail(status, code);
    };
    const wrapper = await openWallet(locale);
    await wrapper.findAll('[data-slot="pending-continue"]')[0]!.trigger("click");
    await settle();
    const rows = rowsOf(wrapper);
    expect(rows[0]!.find('[data-slot="pending-error"]').text()).toBe(i18n().t(`profile.wallet.topup.errors.${key === "start_failed" ? "startFailed" : key}`));
    expect(rows[0]!.find('[data-slot="pending-error"]').attributes("role")).toBe("alert");
    expect(rows[1]!.find('[data-slot="pending-error"]').exists()).toBe(false);
    expect(navigateToMock).not.toHaveBeenCalled();
    onContinue = () => ({ redirectUrl: "https://gateway.test/StartPay/A0009" });
    await wrapper.findAll('[data-slot="pending-continue"]')[0]!.trigger("click");
    await settle();
    expect(navigateToMock).toHaveBeenCalledWith("https://gateway.test/StartPay/A0009", { external: true });
  });

  it.each([
    [409, "topup_not_open"],
    [409, "topup_redirect_limit"],
    [404, "topup_not_found"],
  ])("says the payment can no longer be continued on %s %s and refreshes the wallet", async (status, code) => {
    wallet = balance([pending()]);
    onContinue = () => {
      throw fail(status, code);
    };
    const wrapper = await openWallet(locale);
    const before = walletCalls.length;
    wallet = balance();
    await wrapper.find('[data-slot="pending-continue"]').trigger("click");
    await settle();
    expect(walletCalls.length).toBeGreaterThan(before);
    expect(wrapper.find('[data-slot="pending-topup"]').exists()).toBe(false);
  });

  it("has no axe violations with a continue button and a row error", async () => {
    wallet = balance([pending()]);
    onContinue = () => {
      throw fail(502, "payment_start_failed");
    };
    const wrapper = await openWallet(locale);
    await wrapper.find('[data-slot="pending-continue"]').trigger("click");
    await settle();
    expect(await axeViolations(wrapper.element as Element)).toEqual([]);
  });
});

describe.each(["en", "fa"] as const)("Returning from the bank (%s)", (locale) => {
  const notice = (wrapper: Wrapper) => wrapper.find('[data-slot="wallet-topup-notice"]');
  const route = () => useRoute();

  it.each([
    ["succeeded", "profile.wallet.result.succeeded"],
    ["not_completed", "profile.wallet.result.notCompleted"],
    ["under_review", "profile.wallet.result.underReview"],
    ["late", "profile.wallet.result.late"],
    ["replaced", "profile.wallet.result.replaced"],
    ["pending", "profile.wallet.result.pending"],
  ] as const)("shows the server's %s outcome once, removes the parameter and refreshes the balance", async (outcome, key) => {
    onResult = (id) => ({ id, amountToman: 250_000, outcome });
    const wrapper = await openWallet(locale, `?topup=${ID}`);
    expect(results).toEqual([ID]);
    expect(notice(wrapper).exists()).toBe(true);
    expect(notice(wrapper).attributes("data-outcome")).toBe(outcome);
    expect(notice(wrapper).attributes("role")).toBe("status");
    expect(notice(wrapper).text()).toBe(i18n().t(key, { amount: digitsOf("250,000", locale) }));
    expect(route().query.topup).toBeUndefined();
    expect(walletCalls.length).toBeGreaterThanOrEqual(2); // the page's own read, then the refresh
  });

  it("names the amount that was added", async () => {
    const wrapper = await openWallet(locale, `?topup=${ID}`);
    expect(notice(wrapper).text()).toContain(digitsOf("250,000", locale));
  });

  it("goes away when dismissed, and never comes back on the same page", async () => {
    const wrapper = await openWallet(locale, `?topup=${ID}`);
    await wrapper.find('[data-slot="wallet-topup-notice-dismiss"]').trigger("click");
    await settle();
    expect(notice(wrapper).exists()).toBe(false);
    expect(results).toEqual([ID]);
  });

  it("shows nothing on a plain visit, which is what a refresh after the parameter was removed is", async () => {
    const wrapper = await openWallet(locale);
    expect(results).toEqual([]);
    expect(notice(wrapper).exists()).toBe(false);
  });

  it("ignores a parameter that is not a top-up id: nothing is asked, the parameter is removed", async () => {
    const wrapper = await openWallet(locale, "?topup=<script>alert(1)</script>");
    expect(results).toEqual([]);
    expect(notice(wrapper).exists()).toBe(false);
    expect(route().query.topup).toBeUndefined();
  });

  it("says nothing for a top-up that is not the shopper's (404), and still removes the parameter", async () => {
    onResult = () => {
      throw fail(404, "topup_not_found");
    };
    const wrapper = await openWallet(locale, `?topup=${OTHER}`);
    expect(notice(wrapper).exists()).toBe(false);
    expect(route().query.topup).toBeUndefined();
  });

  it("says it could not check the result when the server fails, without claiming the payment failed", async () => {
    onResult = () => {
      throw fail(500, "internal_error");
    };
    const wrapper = await openWallet(locale, `?topup=${ID}`);
    expect(notice(wrapper).attributes("data-outcome")).toBe("unavailable");
    expect(notice(wrapper).text()).toBe(i18n().t("profile.wallet.result.unavailable"));
    expect(route().query.topup).toBeUndefined();
  });

  it("keeps other query parameters", async () => {
    const wrapper = await openWallet(locale, `?topup=${ID}&x=1`);
    expect(notice(wrapper).exists()).toBe(true);
    expect(route().query).toEqual({ x: "1" });
  });

  it("has no axe violations with a notice", async () => {
    const wrapper = await openWallet(locale, `?topup=${ID}`);
    expect(await axeViolations(wrapper.element as Element)).toEqual([]);
  });
});
