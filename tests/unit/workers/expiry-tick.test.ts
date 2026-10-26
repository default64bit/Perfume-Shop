// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { Db } from "../../../server/database/types";
import { createExpiryTick, EXPIRY_INTERVAL_MS } from "../../../server/workers/expiry-tick";

// The worker's one-minute expiry duty (ADR-0027), driven with a fake clock and a fake service.
const db = {} as Db;
const T0 = new Date("2026-10-23T12:00:00.000Z").getTime();

function setup(summary = { expired: 2, noCallbackCases: 1, unknownCases: 1 }) {
  let at = T0;
  const lines: Record<string, unknown>[] = [];
  const expire = vi.fn(async (_deps: { db: Db; now: () => Date }) => summary);
  let n = 0;
  const tick = createExpiryTick({ db, now: () => new Date(at), log: (line) => lines.push(line), expire, newCorrelationId: () => `corr-${(n += 1)}` });
  return { tick, expire, lines, advance: (ms: number) => void (at += ms), setAt: (ms: number) => void (at = ms) };
}

describe("the expiry tick", () => {
  it("runs on the first call so a restarted worker catches up at once, passing the database and the clock", async () => {
    const { tick, expire, advance } = setup();
    expect(await tick()).toEqual({ expired: 2, noCallbackCases: 1, unknownCases: 1 });
    expect(expire).toHaveBeenCalledTimes(1);
    const deps = expire.mock.calls[0]![0];
    expect(deps.db).toBe(db);
    advance(5);
    expect(deps.now().getTime()).toBe(T0 + 5);
  });

  it("runs at most once per minute however often the loop calls it", async () => {
    const { tick, expire, advance } = setup();
    await tick();
    for (let i = 0; i < 29; i += 1) {
      advance(2_000); // the worker's 2-second loop
      await tick();
    }
    expect(expire).toHaveBeenCalledTimes(1); // 58 seconds elapsed
    advance(2_000); // 60 seconds
    await tick();
    expect(expire).toHaveBeenCalledTimes(2);
    advance(EXPIRY_INTERVAL_MS - 1);
    expect(await tick()).toBeNull();
    advance(1);
    await tick();
    expect(expire).toHaveBeenCalledTimes(3);
  });

  it("logs one line per run with its own correlation id and the counts", async () => {
    const { tick, lines, advance } = setup();
    await tick();
    advance(EXPIRY_INTERVAL_MS);
    await tick();
    expect(lines).toEqual([
      { level: "info", event: "intent_expiry", correlationId: "corr-1", expired: 2, noCallbackCases: 1, unknownCases: 1 },
      { level: "info", event: "intent_expiry", correlationId: "corr-2", expired: 2, noCallbackCases: 1, unknownCases: 1 },
    ]);
  });

  it("stays quiet when nothing was due", async () => {
    const { tick, lines, expire } = setup({ expired: 0, noCallbackCases: 0, unknownCases: 0 });
    await tick();
    expect(expire).toHaveBeenCalledTimes(1);
    expect(lines).toEqual([]);
  });

  it("logs a failure with the error name only, never throws, and tries again on the next interval", async () => {
    const { tick, expire, lines, advance } = setup();
    expire.mockRejectedValueOnce(Object.assign(new Error("password=secret host=db.internal"), { name: "ConnectionError" }));
    await expect(tick()).resolves.toBeNull();
    expect(lines).toEqual([{ level: "error", event: "intent_expiry_error", correlationId: "corr-1", message: "ConnectionError" }]);
    expect(JSON.stringify(lines)).not.toContain("secret");
    advance(30_000);
    await tick();
    expect(expire).toHaveBeenCalledTimes(1);
    advance(30_000);
    await tick();
    expect(expire).toHaveBeenCalledTimes(2);
  });
});
