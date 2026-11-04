// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { SMS_TEMPLATE_CONFIG_KEYS, smsTemplateEnvName } from "../../../shared/constants/notification-catalog";
import { createKavenegarProvider, emptyEnglishSlotWarnings, kavenegarSettingsFromEnv, parseKavenegarTimeout, type KavenegarSettings, type KavenegarTemplates } from "../../../server/notifications/kavenegar";
import { resolveSmsProvider, type SmsMessage } from "../../../server/notifications/providers";
import { ACCOUNT_CODES, kavenegarAccepted, kavenegarError, OTHER_TRANSIENT_CODES, PERMANENT_CODES, type RecordedResponse } from "../../fixtures/kavenegar-responses";

// The Kavenegar adapter against recorded responses (notifications spec "Production SMS provider: Kavenegar").
// No test here touches the network.

const API_KEY = "kv-secret-API-key-0123456789";
const RECIPIENT = "+989121234567";

const templates = (): KavenegarTemplates =>
  Object.fromEntries(SMS_TEMPLATE_CONFIG_KEYS.map((key) => [key, { fa: `${key}Fa`, en: `${key}En` }]));

const settings = (overrides: Partial<KavenegarSettings> = {}): KavenegarSettings => ({ apiKey: API_KEY, timeoutMs: 10_000, templates: templates(), ...overrides });

interface Call {
  url: string;
  form: URLSearchParams;
}

function setup(respond: RecordedResponse | ((call: Call) => Promise<Response> | RecordedResponse), overrides: Partial<KavenegarSettings> = {}) {
  const calls: Call[] = [];
  const logs: Record<string, unknown>[] = [];
  const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const call = { url: String(url), form: new URLSearchParams(String(init?.body)) };
    calls.push(call);
    const answer = typeof respond === "function" ? await respond(call) : respond;
    if (answer instanceof Response) return answer;
    return new Response(answer.body, { status: answer.status });
  }) as unknown as typeof fetch;
  const provider = createKavenegarProvider(settings(overrides), { fetch: fetchImpl, log: (line) => logs.push(line) });
  return { provider, calls, logs };
}

/** A fetch that never answers and rejects with an AbortError when its signal fires, as real fetch does. */
const abortAwareFetch = () =>
  vi.fn(
    (_url: unknown, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => init?.signal?.addEventListener("abort", () => reject(new DOMException("This operation was aborted", "AbortError")))),
  ) as unknown as typeof fetch;

const message = (overrides: Partial<SmsMessage> = {}): SmsMessage => ({ eventKey: "order.paid", locale: "fa", recipient: RECIPIENT, tokens: ["۱۰۲۴", "۱٬۲۵۰٬۰۰۰"], ...overrides });

describe("request shape", () => {
  it("posts a form-encoded verify/lookup call with the template and tokens, and treats status 200/200 as accepted", async () => {
    const { provider, calls } = setup(kavenegarAccepted);
    expect(await provider.send(message())).toEqual({ ok: true });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe(`https://api.kavenegar.com/v1/${API_KEY}/verify/lookup.json`);
    expect(Object.fromEntries(calls[0]!.form)).toEqual({ receptor: "09121234567", template: "orderPaidFa", token: "۱۰۲۴", token2: "۱٬۲۵۰٬۰۰۰" });
  });

  it("sends the OTP code as the one token of the otp template", async () => {
    const { provider, calls } = setup(kavenegarAccepted);
    expect(await provider.send({ eventKey: "otp", locale: "en", recipient: RECIPIENT, tokens: ["04821"] })).toEqual({ ok: true });
    expect(Object.fromEntries(calls[0]!.form)).toEqual({ receptor: "09121234567", template: "otpEn", token: "04821" });
  });

  it("is not accepted when only one of the HTTP status and return.status says 200", async () => {
    const wrongBody = setup({ status: 200, body: JSON.stringify({ return: { status: 418, message: "x" } }) });
    expect(await wrongBody.provider.send(message())).toMatchObject({ ok: false, category: "kavenegar_418" });
    const wrongHttp = setup({ status: 502, body: kavenegarAccepted.body });
    expect(await wrongHttp.provider.send(message())).toEqual({ ok: false, permanent: false, category: "unreadable_response" });
    const noBody = setup({ status: 200, body: "<html>gateway</html>" });
    expect(await noBody.provider.send(message())).toEqual({ ok: false, permanent: false, category: "unreadable_response" });
  });

  it("refuses a recipient that is not a canonical Iranian mobile without calling Kavenegar", async () => {
    const { provider, calls } = setup(kavenegarAccepted);
    expect(await provider.send(message({ recipient: "09121234567" }))).toEqual({ ok: false, permanent: true, category: "invalid_recipient" });
    expect(calls).toHaveLength(0);
  });
});

describe("error classes", () => {
  it.each(PERMANENT_CODES)("%i is permanent: that message fails", async (code) => {
    const { provider, logs } = setup(kavenegarError(code));
    expect(await provider.send(message())).toEqual({ ok: false, permanent: true, category: `kavenegar_${code}` });
    expect(logs).toEqual([]);
  });

  it.each(ACCOUNT_CODES)("%i is transient and logged at error level with the category only", async (code) => {
    const { provider, logs } = setup(kavenegarError(code));
    expect(await provider.send(message())).toEqual({ ok: false, permanent: false, category: `kavenegar_${code}` });
    expect(logs).toEqual([{ level: "error", event: "sms_provider_account_error", provider: "kavenegar", category: `kavenegar_${code}` }]);
  });

  it.each(OTHER_TRANSIENT_CODES)("%i is transient without an error-level log", async (code) => {
    const { provider, logs } = setup(kavenegarError(code));
    expect(await provider.send(message())).toEqual({ ok: false, permanent: false, category: `kavenegar_${code}` });
    expect(logs).toEqual([]);
  });

  it.each([500, 502, 503])("HTTP %i without a readable body is transient", async (status) => {
    const { provider } = setup({ status, body: "Bad gateway" });
    expect(await provider.send(message())).toEqual({ ok: false, permanent: false, category: `kavenegar_${status}` });
  });

  it("is transient for a network error", async () => {
    const { provider } = setup(() => Promise.reject(new TypeError("fetch failed")));
    expect(await provider.send(message())).toEqual({ ok: false, permanent: false, category: "network_error" });
  });

  it("makes every OTP failure final, so an OTP is never retried", async () => {
    const otp: SmsMessage = { eventKey: "otp", locale: "fa", recipient: RECIPIENT, tokens: ["12345"] };
    for (const code of [...PERMANENT_CODES, ...ACCOUNT_CODES, ...OTHER_TRANSIENT_CODES]) {
      expect(await setup(kavenegarError(code)).provider.send(otp), `code ${code}`).toMatchObject({ ok: false, permanent: true });
    }
    expect(await setup(() => Promise.reject(new TypeError("fetch failed"))).provider.send(otp)).toMatchObject({ ok: false, permanent: true, category: "network_error" });
    const slow = createKavenegarProvider(settings({ timeoutMs: 1_000 }), { fetch: abortAwareFetch() });
    vi.useFakeTimers();
    try {
      const result = slow.send(otp);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(await result).toMatchObject({ ok: false, permanent: true, category: "timeout" });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("timeout", () => {
  it("aborts the call at NUXT_KAVENEGAR_TIMEOUT_MS, once, as a transient timeout", async () => {
    vi.useFakeTimers();
    try {
      const fetchImpl = abortAwareFetch();
      const provider = createKavenegarProvider(settings({ timeoutMs: 2_500 }), { fetch: fetchImpl });
      let settled = false;
      const pending = provider.send(message()).then((result) => {
        settled = true;
        return result;
      });
      await vi.advanceTimersByTimeAsync(2_499);
      expect(settled).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      expect(await pending).toEqual({ ok: false, permanent: false, category: "timeout" });
      expect(fetchImpl).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    [999, null],
    [1_000, 1_000],
    ["10000", 10_000],
    [60_000, 60_000],
    [60_001, null],
    ["abc", null],
    [1_000.5, null],
  ])("parses the timeout %j as %j (range 1000 to 60000)", (value, expected) => {
    expect(parseKavenegarTimeout(value)).toBe(expected);
  });
});

describe("English falls back to the Persian template", () => {
  it("uses the fa template of the same event when the en slot is empty, and the en template when set", async () => {
    const empty = setup(kavenegarAccepted, { templates: { ...templates(), orderPaid: { fa: "peydaOrderPaidFa", en: "" } } });
    await empty.provider.send(message({ locale: "en", tokens: ["1024", "1,250,000"] }));
    expect(empty.calls[0]!.form.get("template")).toBe("peydaOrderPaidFa");
    expect(empty.calls[0]!.form.get("token2")).toBe("1,250,000");
    const blank = setup(kavenegarAccepted, { templates: { ...templates(), orderPaid: { fa: "peydaOrderPaidFa", en: "   " } } });
    await blank.provider.send(message({ locale: "en" }));
    expect(blank.calls[0]!.form.get("template")).toBe("peydaOrderPaidFa");
    const set = setup(kavenegarAccepted);
    await set.provider.send(message({ locale: "en" }));
    expect(set.calls[0]!.form.get("template")).toBe("orderPaidEn");
  });

  it("never substitutes another event's template: a missing fa slot is a permanent failure without a call", async () => {
    const { provider, calls } = setup(kavenegarAccepted, { templates: { ...templates(), orderPaid: { fa: "", en: "" } } });
    expect(await provider.send(message({ locale: "en" }))).toEqual({ ok: false, permanent: true, category: "template_missing" });
    expect(calls).toHaveLength(0);
  });

  it("warns once per empty en slot, naming the variables only", () => {
    const warnings = emptyEnglishSlotWarnings({ ...templates(), orderPaid: { fa: "a", en: "" }, otp: { fa: "a" }, refundCompleted: { fa: "a", en: "  " } });
    expect(warnings).toHaveLength(3);
    expect(warnings.join("\n")).toContain("NUXT_SMS_TEMPLATE_ORDER_PAID_EN");
    expect(warnings.join("\n")).toContain("NUXT_SMS_TEMPLATE_OTP_EN");
    expect(warnings.join("\n")).toContain("NUXT_SMS_TEMPLATE_REFUND_COMPLETED_EN");
    expect(emptyEnglishSlotWarnings(templates())).toEqual([]);
  });
});

describe("tracking code token", () => {
  const shipped = (code: string): SmsMessage => ({ eventKey: "order.shipped", locale: "fa", recipient: RECIPIENT, tokens: ["۱۰۲۴", code] });

  it("sends the tracking code with its whitespace removed", async () => {
    const { provider, calls } = setup(kavenegarAccepted);
    await provider.send(shipped(" RR 123 456 789 IR\n"));
    expect(Object.fromEntries(calls[0]!.form)).toMatchObject({ template: "orderShippedFa", token: "۱۰۲۴", token2: "RR123456789IR" });
  });

  it.each(["AB-123", "ab_12", "کد۱۲۳", "12/34", "RR.1", ""])("sends the shipped-without-tracking template when %j is not only letters and digits", async (code) => {
    const { provider, calls } = setup(kavenegarAccepted);
    expect(await provider.send(shipped(code))).toEqual({ ok: true });
    expect(Object.fromEntries(calls[0]!.form)).toEqual({ receptor: "09121234567", template: "orderShippedUntrackedFa", token: "۱۰۲۴" });
  });

  it("uses the untracked en slot, falling back to its fa slot", async () => {
    const { provider, calls } = setup(kavenegarAccepted, { templates: { ...templates(), orderShippedUntracked: { fa: "untrackedFa", en: "" } } });
    await provider.send({ ...shipped("AB-1"), locale: "en" });
    expect(calls[0]!.form.get("template")).toBe("untrackedFa");
  });

  it("rejects a code over 100 characters as untrackable rather than sending it", async () => {
    const { provider, calls } = setup(kavenegarAccepted);
    await provider.send(shipped("A".repeat(101)));
    expect(calls[0]!.form.get("template")).toBe("orderShippedUntrackedFa");
    await provider.send(shipped("A".repeat(100)));
    expect(calls[1]!.form.get("token2")).toBe("A".repeat(100));
  });

  it("sends the event shipped without tracking as given", async () => {
    const { provider, calls } = setup(kavenegarAccepted);
    await provider.send({ eventKey: "order.shipped_untracked", locale: "fa", recipient: RECIPIENT, tokens: ["۱۰۲۴"] });
    expect(Object.fromEntries(calls[0]!.form)).toMatchObject({ template: "orderShippedUntrackedFa", token: "۱۰۲۴" });
  });
});

describe("token rules and the three-token limit", () => {
  it.each([
    ["a space", ["1024", "1 250"]],
    ["an underscore", ["10_24", "5"]],
    ["a line break", ["1024", "12\n50"]],
    ["an empty value", ["1024", ""]],
    ["over 100 characters", ["1024", "9".repeat(101)]],
  ])("refuses a token with %s without a call", async (_label, tokens) => {
    const { provider, calls } = setup(kavenegarAccepted);
    expect(await provider.send(message({ tokens }))).toEqual({ ok: false, permanent: true, category: "invalid_token" });
    expect(calls).toHaveLength(0);
  });

  it("refuses the wrong number of tokens, and an unknown event", async () => {
    const { provider, calls } = setup(kavenegarAccepted);
    expect(await provider.send(message({ tokens: ["1", "2", "3", "4"] }))).toMatchObject({ ok: false, permanent: true, category: "invalid_tokens" });
    expect(await provider.send(message({ tokens: ["1"] }))).toMatchObject({ category: "invalid_tokens" });
    expect(await provider.send(message({ eventKey: "order.unknown" }))).toMatchObject({ category: "unknown_event" });
    expect(calls).toHaveLength(0);
  });
});

describe("the key never leaks", () => {
  const leaky = (text: string) => !text.includes(API_KEY) && !text.includes("api.kavenegar.com") && !text.includes("/verify/lookup");

  it("keeps the key and URL out of results, logs and thrown errors for every failure path", async () => {
    const results: unknown[] = [];
    const logs: Record<string, unknown>[] = [];
    const url = `https://api.kavenegar.com/v1/${API_KEY}/verify/lookup.json`;
    const failures: (() => Promise<Response>)[] = [
      () => Promise.reject(new TypeError(`fetch failed: connect ECONNREFUSED ${url}`, { cause: new Error(url) })),
      () => Promise.reject(Object.assign(new Error(`The operation to ${url} timed out`), { name: "TimeoutError" })),
      () => Promise.resolve(new Response(JSON.stringify({ return: { status: 418, message: `rejected ${url}` } }), { status: 418 })),
      () => Promise.resolve(new Response(`upstream ${url}`, { status: 502 })),
      () => Promise.resolve(new Response(`not json ${API_KEY}`, { status: 200 })),
    ];
    for (const failure of failures) {
      const provider = createKavenegarProvider(settings(), { fetch: vi.fn(failure) as unknown as typeof fetch, log: (line) => logs.push(line) });
      for (const eventKey of ["order.paid", "otp"]) {
        results.push(await provider.send(eventKey === "otp" ? { eventKey, locale: "fa", recipient: RECIPIENT, tokens: ["12345"] } : message()));
      }
    }
    expect(leaky(JSON.stringify(results))).toBe(true);
    expect(leaky(JSON.stringify(logs))).toBe(true);
    for (const result of results) expect(result).toMatchObject({ ok: false, category: expect.stringMatching(/^[a-z0-9_]+$/) });
  });

  it("never writes the recipient, the tokens or the OTP code into a log line", async () => {
    const { provider, logs } = setup(kavenegarError(418));
    await provider.send({ eventKey: "otp", locale: "fa", recipient: RECIPIENT, tokens: ["48213"] });
    const text = JSON.stringify(logs);
    expect(text).not.toMatch(/48213|989121234567|09121234567/);
  });
});

describe("configuration", () => {
  it("is built from the environment, with the documented defaults", () => {
    const env: Record<string, string> = { NUXT_KAVENEGAR_API_KEY: ` ${API_KEY} `, NUXT_SMS_TEMPLATE_ORDER_SHIPPED_UNTRACKED_FA: "untrackedFa", NUXT_SMS_TEMPLATE_OTP_EN: "otpEn" };
    const built = kavenegarSettingsFromEnv(env);
    expect(built).toMatchObject({ apiKey: API_KEY, timeoutMs: 10_000 });
    expect(built.templates.orderShippedUntracked).toEqual({ fa: "untrackedFa", en: "" });
    expect(built.templates.otp).toEqual({ fa: "", en: "otpEn" });
    expect(kavenegarSettingsFromEnv({ ...env, NUXT_KAVENEGAR_TIMEOUT_MS: "30000" }).timeoutMs).toBe(30_000);
    expect(kavenegarSettingsFromEnv({ ...env, NUXT_KAVENEGAR_TIMEOUT_MS: "5" }).timeoutMs).toBe(10_000);
    expect(smsTemplateEnvName("orderShippedUntracked", "fa")).toBe("NUXT_SMS_TEMPLATE_ORDER_SHIPPED_UNTRACKED_FA");
  });

  it("refuses to start without an API key, naming the variable only", () => {
    expect(() => createKavenegarProvider(settings({ apiKey: "  " }))).toThrow("Kavenegar API key");
  });

  it("is selected by NUXT_SMS_PROVIDER=kavenegar, in production too", async () => {
    const fetchImpl = vi.fn(async () => new Response(kavenegarAccepted.body, { status: 200 })) as unknown as typeof fetch;
    const provider = resolveSmsProvider("kavenegar", "production", () => {}, { kavenegar: settings(), fetch: fetchImpl });
    expect(await provider.send(message())).toEqual({ ok: true });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(() => resolveSmsProvider("kavenegar", "production", () => {})).toThrow(/Kavenegar settings/);
    expect(() => resolveSmsProvider("mock", "production", () => {})).toThrow(/production/);
    expect(() => resolveSmsProvider("nope", "production", () => {})).toThrow(/Unknown NUXT_SMS_PROVIDER/);
  });
});
