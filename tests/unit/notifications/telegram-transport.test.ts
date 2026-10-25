// @vitest-environment node
import http from "node:http";
import https from "node:https";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { createBotApiClient, createProxyAgent, type BotApiClient, type BotApiResult } from "../../../server/notifications/telegram/client";
import { proxyUrlError, resolveTelegramConfig } from "../../../server/notifications/telegram/config";
import { createPacer } from "../../../server/notifications/telegram/pacer";
import { BACKOFF_MAX_MS, BACKOFF_START_MS, createLongPollingSource, pollLockKey } from "../../../server/notifications/telegram/poller";
import { createWindowLimiter } from "../../../server/notifications/telegram/rate-limit";
import { startFakeTelegram, type FakeTelegram } from "../../fixtures/fake-telegram";

// Matrix T12 (proxy and config) and the transport pieces of T8 and T10: configuration states, the Telegram-only proxy
// agent, SOCKS refused, the sender's pacing, the rate-limit windows, and the polling loop's backoff and health reports.

const ENV = { NUXT_TELEGRAM_BOT_TOKEN: "123:secret-token", NUXT_TELEGRAM_BOT_USERNAME: "shop_bot" };

describe("Telegram configuration (T12)", () => {
  it("is operational with a token and a username, with the documented defaults", () => {
    expect(resolveTelegramConfig(ENV)).toMatchObject({ state: "operational", apiBaseUrl: "https://api.telegram.org", proxyUrl: null, timeoutMs: 10_000, pollTimeoutSeconds: 30, errors: [] });
  });

  it("is simply not configured without a token, with no error to report", () => {
    expect(resolveTelegramConfig({})).toMatchObject({ state: "not_configured", errors: [] });
  });

  it("treats a token without a username (or the reverse) as a configuration error and not configured", () => {
    expect(resolveTelegramConfig({ NUXT_TELEGRAM_BOT_TOKEN: "123:secret-token" })).toMatchObject({ state: "not_configured", errors: [expect.stringContaining("NUXT_TELEGRAM_BOT_USERNAME")] });
    expect(resolveTelegramConfig({ NUXT_TELEGRAM_BOT_USERNAME: "shop_bot" })).toMatchObject({ state: "not_configured", errors: [expect.stringContaining("NUXT_TELEGRAM_BOT_TOKEN")] });
  });

  it("honours the kill switch only for the literal false", () => {
    expect(resolveTelegramConfig({ ...ENV, NUXT_ADMIN_CHANNEL_TELEGRAM_ENABLED: "false" }).state).toBe("disabled");
    expect(resolveTelegramConfig({ ...ENV, NUXT_ADMIN_CHANNEL_TELEGRAM_ENABLED: "true" }).state).toBe("operational");
  });

  it("accepts http and https proxies and keeps the URL", () => {
    expect(resolveTelegramConfig({ ...ENV, NUXT_TELEGRAM_PROXY_URL: "http://user:pass@proxy.test:3128" })).toMatchObject({ state: "operational", proxyUrl: "http://user:pass@proxy.test:3128" });
    expect(resolveTelegramConfig({ ...ENV, NUXT_TELEGRAM_PROXY_URL: "https://proxy.test" }).state).toBe("operational");
  });

  it("rejects a SOCKS proxy with a clear message, and makes the channel not configured", () => {
    const config = resolveTelegramConfig({ ...ENV, NUXT_TELEGRAM_PROXY_URL: "socks5://user:hunter2@proxy.test:1080" });
    expect(config).toMatchObject({ state: "not_configured", proxyUrl: null });
    expect(config.errors).toEqual(["NUXT_TELEGRAM_PROXY_URL uses SOCKS, which is not supported; use an http:// or https:// proxy"]);
  });

  it("rejects an unparsable proxy, a bad API base and bad numbers, never echoing a value", () => {
    const config = resolveTelegramConfig({ ...ENV, NUXT_TELEGRAM_PROXY_URL: "not a url", NUXT_TELEGRAM_API_BASE_URL: "ftp://x", NUXT_TELEGRAM_TIMEOUT_MS: "-5", NUXT_TELEGRAM_POLL_TIMEOUT_SECONDS: "abc" });
    expect(config.state).toBe("not_configured");
    expect(config.errors).toHaveLength(4);
    expect(config.errors.join("\n")).not.toMatch(/not a url|ftp|-5|abc|secret-token/);
    expect(proxyUrlError("ftp://proxy.test")).toContain("http:// or https://");
  });
});

describe("the Telegram-only proxy (T12)", () => {
  const closers: (() => Promise<void>)[] = [];
  afterEach(async () => {
    for (const close of closers.splice(0)) await close();
  });

  async function refusingProxy() {
    const seen: string[] = [];
    const server = http.createServer();
    server.on("connect", (req, socket) => {
      seen.push(req.url ?? "");
      socket.end("HTTP/1.1 403 Forbidden\r\n\r\n");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    closers.push(() => new Promise((resolve) => (server.closeAllConnections(), server.close(() => resolve()))));
    return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, seen };
  }

  it("builds a per-agent https proxy that is not the global agent", () => {
    const agent = createProxyAgent("http://proxy.test:3128");
    expect(agent).toBeInstanceOf(https.Agent);
    expect(agent).not.toBe(https.globalAgent);
    agent.destroy();
  });

  it("sends Bot API calls to the real host through a CONNECT tunnel, and reports a refused tunnel as a network error without text", async () => {
    const proxy = await refusingProxy();
    const client = createBotApiClient({ token: "123:secret-token", apiBaseUrl: "https://api.telegram.org", proxyUrl: proxy.url, timeoutMs: 3_000 });
    closers.push(async () => client.close());
    const result = await client.call("getMe");
    expect(result).toEqual({ kind: "network_error" });
    expect(proxy.seen).toEqual(["api.telegram.org:443"]);
    expect(JSON.stringify(result)).not.toContain("secret-token");
  });

  it("does not use the proxy for a plain-http API base (a test fake or a local relay)", async () => {
    const proxy = await refusingProxy();
    const fake = await startFakeTelegram();
    closers.push(() => fake.close());
    const client = createBotApiClient({ token: fake.token, apiBaseUrl: fake.url, proxyUrl: proxy.url, timeoutMs: 3_000 });
    closers.push(async () => client.close());
    expect(await client.call("getMe")).toMatchObject({ kind: "answer", answer: { status: 200 } });
    expect(proxy.seen).toEqual([]);
  });

  it("never lets a proxy touch anything but its own agent: other https traffic keeps the global agent", async () => {
    const proxy = await refusingProxy();
    const client = createBotApiClient({ token: "t", apiBaseUrl: "https://api.telegram.org", proxyUrl: proxy.url, timeoutMs: 500 });
    closers.push(async () => client.close());
    expect((https.globalAgent as unknown as { proxyEnv?: unknown }).proxyEnv).toBeUndefined();
  });

  it("times out a call that never answers", async () => {
    const server = http.createServer(() => undefined);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    closers.push(() => new Promise((resolve) => (server.closeAllConnections(), server.close(() => resolve()))));
    const client = createBotApiClient({ token: "t", apiBaseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, proxyUrl: null, timeoutMs: 100 });
    closers.push(async () => client.close());
    expect(await client.call("getMe")).toEqual({ kind: "network_error" });
  });
});

describe("the sender's pacing", () => {
  const clock = () => {
    let now = 0;
    const slept: number[] = [];
    return { clock: { now: () => now, sleep: async (ms: number) => (slept.push(ms), (now += ms)) }, slept, at: () => now };
  };

  it("spaces messages to one chat by a second, and lets other chats go at once", async () => {
    const c = clock();
    const pacer = createPacer(c.clock);
    await pacer.acquire("a");
    await pacer.acquire("b");
    expect(c.slept).toEqual([]);
    await pacer.acquire("a");
    expect(c.slept).toEqual([1_000]);
  });

  it("holds the twenty-first message in a second until the window frees", async () => {
    const c = clock();
    const pacer = createPacer(c.clock);
    for (let n = 0; n < 20; n += 1) await pacer.acquire(`chat-${n}`);
    expect(c.slept).toEqual([]);
    await pacer.acquire("chat-21");
    expect(c.slept).toEqual([1_000]);
  });
});

describe("rate-limit windows (T8)", () => {
  it("allows the limit, refuses the next once with a reply, then silently, and frees after the window", () => {
    let now = 0;
    const limiter = createWindowLimiter(3, 1_000, () => now);
    expect([1, 2, 3].map(() => limiter.hit("u"))).toEqual(["allowed", "allowed", "allowed"]);
    expect(limiter.hit("u")).toBe("limited_first");
    expect(limiter.hit("u")).toBe("limited");
    expect(limiter.hit("other")).toBe("allowed");
    now = 1_001;
    expect(limiter.hit("u")).toBe("allowed");
  });
});

describe("the polling source (T10 transport)", () => {
  const ok = (updates: unknown[]): BotApiResult => ({ kind: "answer", answer: { status: 200, body: { ok: true, result: updates } } });

  /** A client that plays a script of answers; the loop is aborted as the last one is handed out. */
  function scripted(answers: BotApiResult[], abort: () => void) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- payloads are free-form JSON the tests read deeply
    const calls: { method: string; payload: any }[] = [];
    const client: BotApiClient = {
      call: async (method, payload) => {
        calls.push({ method, payload });
        const next = answers.shift();
        if (!answers.length) abort();
        return next ?? ok([]);
      },
      close: () => undefined,
    };
    return { client, calls };
  }

  async function run(answers: BotApiResult[]) {
    const stop = new AbortController();
    const { client, calls } = scripted(answers, () => stop.abort());
    const handled: unknown[] = [];
    const outcomes: unknown[] = [];
    const logs: Record<string, unknown>[] = [];
    const sleeps: number[] = [];
    const source = createLongPollingSource({ client, pollTimeoutSeconds: 30, timeoutMs: 10_000, log: (line) => logs.push(line), onOutcome: async (outcome) => void outcomes.push(outcome), sleep: async (ms) => void sleeps.push(ms) });
    await source.run(async (update) => void handled.push(update), stop.signal);
    return { calls, handled, outcomes, logs, sleeps };
  }

  it("asks for messages only, with the long-poll wait, and advances the offset past what it handled", async () => {
    const result = await run([ok([{ update_id: 7 }, { update_id: 9 }]), ok([])]);
    expect(result.handled).toEqual([{ update_id: 7 }, { update_id: 9 }]);
    expect(result.calls[0]!.payload).toEqual({ offset: 0, timeout: 30, allowed_updates: ["message"] });
    expect(result.calls[1]!.payload.offset).toBe(10);
  });

  it("backs off on network errors, reports each to health, and reports one success when it recovers", async () => {
    const result = await run([{ kind: "network_error" }, { kind: "network_error" }, ok([]), ok([])]);
    expect(result.sleeps).toEqual([BACKOFF_START_MS, BACKOFF_START_MS * 2]);
    expect(result.outcomes).toEqual([{ kind: "transient", category: "network_error" }, { kind: "transient", category: "network_error" }, { kind: "success" }]);
    expect(result.logs.filter((line) => line.event === "telegram_poll_failed")).toHaveLength(2);
  });

  it("treats a 401 as a credential failure and waits the longest backoff", async () => {
    const result = await run([{ kind: "answer", answer: { status: 401, body: {} } }, ok([])]);
    expect(result.outcomes[0]).toEqual({ kind: "credential", category: "credential_failure" });
    expect(result.sleeps[0]).toBe(BACKOFF_MAX_MS);
  });

  it("keeps a 429's retry_after as the wait, and a 409 as a conflict", async () => {
    const result = await run([{ kind: "answer", answer: { status: 429, body: { parameters: { retry_after: 12 } } } }, { kind: "answer", answer: { status: 409, body: {} } }, ok([]), ok([])]);
    expect(result.sleeps[0]).toBe(12_000);
    expect(result.outcomes).toEqual([{ kind: "transient", category: "rate_limited" }, { kind: "transient", category: "poll_conflict" }, { kind: "success" }]);
  });

  it("survives a handler that throws and logs only the fact", async () => {
    const stop = new AbortController();
    const { client } = scripted([ok([{ update_id: 1 }, { update_id: 2 }]), ok([])], () => stop.abort());
    const logs: Record<string, unknown>[] = [];
    const seen: number[] = [];
    await createLongPollingSource({ client, pollTimeoutSeconds: 1, timeoutMs: 100, log: (line) => logs.push(line), sleep: async () => undefined }).run(async (update) => {
      seen.push(update.update_id!);
      throw new Error("chat 42 said something");
    }, stop.signal);
    expect(seen).toEqual([1, 2]);
    expect(JSON.stringify(logs)).not.toContain("chat 42");
  });
});

describe("the advisory lock key", () => {
  it("is stable per token, differs between tokens, and fits two int4s", () => {
    const [namespace, key] = pollLockKey("123:abc");
    expect(pollLockKey("123:abc")).toEqual([namespace, key]);
    expect(pollLockKey("456:def")[1]).not.toBe(key);
    for (const value of [namespace, key]) expect(Math.abs(value)).toBeLessThanOrEqual(2 ** 31);
  });
});

export type { FakeTelegram };
