import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { createError, readBody } from "h3";
import SignInForm from "~/components/shop/SignInForm.vue";
import { useSignInDialogStore } from "~/stores/sign-in-dialog";

type Handler = (body: Record<string, unknown>) => unknown;
let onRequest: Handler;
let onVerify: Handler;
const requests: Record<string, unknown>[] = [];
const verifies: Record<string, unknown>[] = [];

registerEndpoint("/api/v1/auth/otp/request", {
  method: "POST",
  handler: async (event) => {
    const body = (await readBody(event)) as Record<string, unknown>;
    requests.push(body);
    return onRequest(body);
  },
});
registerEndpoint("/api/v1/auth/otp/verify", {
  method: "POST",
  handler: async (event) => {
    const body = (await readBody(event)) as Record<string, unknown>;
    verifies.push(body);
    return onVerify(body);
  },
});

const fail = (statusCode: number, code: string, extra: Record<string, unknown> = {}) =>
  createError({ statusCode, statusMessage: "x", data: { code, ...extra } });

const signedIn = { loggedIn: true, user: { givenName: null, familyName: null, isAdmin: false, permissions: [] } };

// Every form is unmounted after its test: the OTP field polls on a one-second interval until it is
// unmounted, and a tick after the file's DOM is gone throws "getComputedStyle is not defined".
const mounted: Array<{ unmount: () => void }> = [];
afterEach(() => {
  for (const wrapper of mounted.splice(0)) {
    try {
      wrapper.unmount();
    } catch {
      // Already unmounted by the test itself.
    }
  }
});

async function mountForm() {
  const wrapper = await mountSuspended(SignInForm);
  mounted.push(wrapper);
  await flushPromises();
  return wrapper;
}
async function typePhone(wrapper: Awaited<ReturnType<typeof mountForm>>, value: string) {
  const input = wrapper.find("input[type=tel]");
  await input.setValue(value);
  return input;
}
async function submit(wrapper: Awaited<ReturnType<typeof mountForm>>) {
  await wrapper.find("form").trigger("submit");
  await flushPromises();
  await new Promise((resolve) => setTimeout(resolve, 20));
  await flushPromises();
}
const codeInput = (wrapper: Awaited<ReturnType<typeof mountForm>>) => wrapper.find("input[autocomplete=one-time-code]");

describe("sign-in form", () => {
  beforeEach(() => {
    requests.length = 0;
    verifies.length = 0;
    sessionStorage.clear();
    useNuxtApp().$queryClient.clear();
    onRequest = () => ({ phone: "+989120000000", expiresIn: 120, resendIn: 30 });
    onVerify = () => signedIn;
    useSignInDialogStore().open();
  });

  it("starts at the phone step with tel semantics", async () => {
    const wrapper = await mountForm();
    const input = wrapper.find("input[type=tel]");
    expect(input.attributes()).toMatchObject({ inputmode: "tel", autocomplete: "tel-national", dir: "ltr" });
  });

  it("reports the code step's title and sub-text so the host shows them in its heading slot", async () => {
    const wrapper = await mountForm();
    const headings = () => (wrapper.emitted("heading") ?? []).map((args) => args[0] as { title: string; description: string });
    expect(headings().at(-1)).toMatchObject({ title: "ورود" });
    await typePhone(wrapper, "09120000000");
    await submit(wrapper);
    expect(codeInput(wrapper).exists()).toBe(true);
    const last = headings().at(-1)!;
    expect(last.title).toBe("کد را وارد کنید");
    // Isolated left-to-right, so the RTL sentence shows the groups in order (not "۰۰۰۰ ۰۰۰ ۰۹۱۲").
    expect(last.description).toContain("\u2066۰۹۱۲ ۰۰۰ ۰۰۰۰\u2069");
    // The form body no longer repeats them.
    expect(wrapper.find("h3").exists()).toBe(false);
  });

  it("normalizes Persian digits on submit and shows the code step with the number", async () => {
    const wrapper = await mountForm();
    await typePhone(wrapper, "۰۹۱۲ ۰۰۰ ۰۰۰۰");
    await submit(wrapper);
    expect(requests).toEqual([{ phone: "+989120000000", locale: "fa" }]);
    // The number is shown in the host heading slot (see the heading test), not in the form body.
    expect(codeInput(wrapper).exists()).toBe(true);
    // the countdown shows and the saved step carries no code
    expect(wrapper.text()).toMatch(/۳۰|۲۹/);
    const saved = JSON.parse(sessionStorage.getItem("sign-in-step")!);
    expect(Object.keys(saved).sort()).toEqual(["expiresAt", "phone", "resendAt"]);
  });

  it("shows an invalid-number line only after submit and sends nothing", async () => {
    const wrapper = await mountForm();
    await typePhone(wrapper, "12345");
    expect(wrapper.find("[role=alert]").exists()).toBe(false);
    await submit(wrapper);
    expect(wrapper.find("[role=alert]").exists()).toBe(true);
    expect(requests).toHaveLength(0);
  });

  it("accepts a pasted Persian code in LTR order and does not submit by itself", async () => {
    const wrapper = await mountForm();
    await typePhone(wrapper, "09120000000");
    await submit(wrapper);
    await codeInput(wrapper).setValue("۰۱۲۳۴");
    await flushPromises();
    const boxes = wrapper.findAll('[data-slot="otp-box"]').map((box) => box.text());
    expect(boxes).toEqual(["۰", "۱", "۲", "۳", "۴"]);
    expect(wrapper.find('[data-slot="otp-field"]').attributes("dir")).toBe("ltr");
    expect(verifies).toHaveLength(0);
  });

  it("verifies on Continue, flips the session cache and closes the dialog", async () => {
    const wrapper = await mountForm();
    await typePhone(wrapper, "09120000000");
    await submit(wrapper);
    await codeInput(wrapper).setValue("01234");
    await flushPromises();
    await submit(wrapper);
    expect(verifies).toEqual([{ phone: "+989120000000", code: "01234" }]);
    expect(useSignInDialogStore().isOpen).toBe(false);
    expect(useNuxtApp().$queryClient.getQueryData(["auth", "session"])).toEqual(signedIn);
    expect(sessionStorage.getItem("sign-in-step")).toBeNull();
  });

  it("fills the code from testCode and shows the test-mode notice", async () => {
    onRequest = () => ({ phone: "+989120000000", expiresIn: 120, resendIn: 30, testCode: "55555" });
    const wrapper = await mountForm();
    await typePhone(wrapper, "09120000000");
    await submit(wrapper);
    expect(wrapper.findAll('[data-slot="otp-box"]').map((box) => box.text().replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0)))).toEqual(["5", "5", "5", "5", "5"]);
    expect(wrapper.find('[data-slot="test-mode-notice"]').exists()).toBe(true);
    expect(verifies).toHaveLength(0);
  });

  it("does not show the test-mode notice when the response has no testCode", async () => {
    const wrapper = await mountForm();
    await typePhone(wrapper, "09120000000");
    await submit(wrapper);
    expect(wrapper.find('[data-slot="test-mode-notice"]').exists()).toBe(false);
  });

  it("clears the boxes on a wrong code and announces it", async () => {
    onVerify = () => {
      throw fail(422, "otp_incorrect");
    };
    const wrapper = await mountForm();
    await typePhone(wrapper, "09120000000");
    await submit(wrapper);
    await codeInput(wrapper).setValue("99999");
    await flushPromises();
    await submit(wrapper);
    expect(wrapper.find("[role=alert]").exists()).toBe(true);
    expect(wrapper.findAll('[data-slot="otp-box"]').every((box) => box.text() === "")).toBe(true);
    // the error clears on the next keystroke
    await codeInput(wrapper).setValue("1");
    await flushPromises();
    expect(wrapper.find("[role=alert]").exists()).toBe(false);
  });

  it("moves to the expired and too-many-attempts states with a send-new-code action", async () => {
    for (const code of ["otp_expired", "otp_attempts_exceeded"]) {
      onVerify = () => {
        throw fail(422, code);
      };
      const wrapper = await mountForm();
      await typePhone(wrapper, "09120000000");
      await submit(wrapper);
      await codeInput(wrapper).setValue("11111");
      await flushPromises();
      await submit(wrapper);
      const before = requests.length;
      await wrapper.find("button[type=button]").trigger("click");
      await flushPromises();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(requests.length).toBe(before + 1);
      wrapper.unmount();
      sessionStorage.clear();
    }
  });

  it("shows a static rate-limit line on the phone step and disables sending", async () => {
    onRequest = () => {
      throw fail(429, "otp_rate_limited", { retryAfter: 600 });
    };
    const wrapper = await mountForm();
    await typePhone(wrapper, "09120000000");
    await submit(wrapper);
    expect(wrapper.find("input[type=tel]").exists()).toBe(true);
    expect(wrapper.find("[role=alert]").text()).toContain("۱۰");
    expect(wrapper.find("button[type=submit]").attributes("disabled")).toBeDefined();
  });

  it("keeps the typed code after a verify failure that is not a code problem", async () => {
    onVerify = () => {
      throw fail(500, "internal_error");
    };
    const wrapper = await mountForm();
    await typePhone(wrapper, "09120000000");
    await submit(wrapper);
    await codeInput(wrapper).setValue("12345");
    await flushPromises();
    await submit(wrapper);
    expect(wrapper.findAll('[data-slot="otp-box"]').map((box) => box.text()).join("")).toBe("۱۲۳۴۵");
    expect(wrapper.find("[role=alert]").exists()).toBe(true);
  });

  it("resumes the code step from this tab's saved state and shows the expired state after expiry", async () => {
    const now = Date.now();
    sessionStorage.setItem("sign-in-step", JSON.stringify({ phone: "+989120000000", expiresAt: now + 60_000, resendAt: now + 10_000 }));
    const resumed = await mountForm();
    expect(codeInput(resumed).exists()).toBe(true);
    resumed.unmount();

    sessionStorage.setItem("sign-in-step", JSON.stringify({ phone: "+989120000000", expiresAt: now - 1000, resendAt: now - 2000 }));
    const expired = await mountForm();
    // After the window closes the expired state shows (a send-new-code action, no code boxes).
    expect(codeInput(expired).exists()).toBe(false);
    expect(expired.find("input[type=tel]").exists()).toBe(false);
    expect(expired.find("button[type=button]").exists()).toBe(true);
    expect(sessionStorage.getItem("sign-in-step")).toBeNull();
  });

  it("shows the intent context line only when an intent is pending", async () => {
    useSignInDialogStore().open({ intent: { kind: "checkout", payload: null, returnPath: "/cart" } });
    const withIntent = await mountForm();
    expect(withIntent.find('[data-slot="intent-context"]').exists()).toBe(true);
    withIntent.unmount();
    useSignInDialogStore().open();
    const without = await mountForm();
    expect(without.find('[data-slot="intent-context"]').exists()).toBe(false);
  });

  it("offers a retry after an SMS transport failure, with neutral copy", async () => {
    onRequest = () => {
      throw fail(503, "sms_unavailable");
    };
    const wrapper = await mountForm();
    await typePhone(wrapper, "09120000000");
    await submit(wrapper);
    expect(wrapper.find("[role=alert]").exists()).toBe(true);
    expect(wrapper.find("button[type=submit]").attributes("disabled")).toBeUndefined();
    onRequest = () => ({ phone: "+989120000000", expiresIn: 120, resendIn: 30 });
    await submit(wrapper);
    expect(codeInput(wrapper).exists()).toBe(true);
    expect(requests).toHaveLength(2);
  });

  it("shows the generic state with a reload action for csrf_rejected and unknown codes", async () => {
    for (const code of ["csrf_rejected", "brand_new_code"]) {
      onRequest = () => {
        throw fail(403, code);
      };
      const wrapper = await mountForm();
      await typePhone(wrapper, "09120000000");
      await submit(wrapper);
      expect(wrapper.find('[data-slot="reload"]').exists()).toBe(true);
      wrapper.unmount();
    }
  });

  it("re-syncs the countdown on resend-too-soon instead of showing an error", async () => {
    const now = Date.now();
    sessionStorage.setItem("sign-in-step", JSON.stringify({ phone: "+989120000000", expiresAt: now + 60_000, resendAt: now - 1000 }));
    onRequest = () => {
      throw fail(429, "otp_resend_too_soon", { retryAfter: 17 });
    };
    const wrapper = await mountForm();
    await wrapper.findAll("button[type=button]")[0]!.trigger("click");
    await flushPromises();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(codeInput(wrapper).exists()).toBe(true);
    expect(wrapper.find("[role=alert]").exists()).toBe(false);
    expect(wrapper.text()).toMatch(/۱[۵-۷]/);
  });

  it("says the same code was sent again when resending inside the window, keeping the attempts untouched", async () => {
    const now = Date.now();
    sessionStorage.setItem("sign-in-step", JSON.stringify({ phone: "+989120000000", expiresAt: now + 60_000, resendAt: now - 1000 }));
    const wrapper = await mountForm();
    await wrapper.findAll("button[type=button]")[0]!.trigger("click");
    await flushPromises();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(requests).toHaveLength(1);
    expect(verifies).toHaveLength(0);
    expect(wrapper.find('[data-slot="resent-notice"]').exists()).toBe(true);
    // the countdown restarts from the server's resendIn
    expect(wrapper.text()).toMatch(/۳۰|۲۹/);
  });

  it("keeps the typed code and offers an immediate retry after a network failure on verify", async () => {
    let calls = 0;
    onVerify = () => {
      calls += 1;
      if (calls === 1) throw fail(500, "x");
      return signedIn;
    };
    const wrapper = await mountForm();
    await typePhone(wrapper, "09120000000");
    await submit(wrapper);
    await codeInput(wrapper).setValue("24680");
    await flushPromises();
    await submit(wrapper);
    expect(wrapper.find("[role=alert]").exists()).toBe(true);
    await submit(wrapper);
    expect(calls).toBe(2);
    expect(useSignInDialogStore().isOpen).toBe(false);
  });
});
