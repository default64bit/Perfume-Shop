// @vitest-environment node
import { describe, expect, it } from "vitest";
import { assertPerfDatabase, gzipBytes, percentile, summarize } from "../../../scripts/perf/analytics-perf-lib";

describe("percentile (nearest rank)", () => {
  it("takes the value at rank ceil(p/100 * n)", () => {
    const twenty = Array.from({ length: 20 }, (_, i) => (i + 1) * 10);
    expect(percentile(twenty, 95)).toBe(190);
    expect(percentile(twenty, 50)).toBe(100);
    expect(percentile(twenty, 100)).toBe(200);
  });

  it("does not depend on input order and handles one sample", () => {
    expect(percentile([300, 10, 200], 95)).toBe(300);
    expect(percentile([42], 95)).toBe(42);
  });

  it("rejects an empty sample", () => {
    expect(() => percentile([], 95)).toThrow();
  });
});

describe("summarize against the 300 ms budget", () => {
  it("passes at exactly 300 ms and fails above it", () => {
    expect(summarize([100, 200, 300]).withinBudget).toBe(true);
    expect(summarize([100, 200, 301]).withinBudget).toBe(false);
  });
});

describe("assertPerfDatabase", () => {
  const url = (db: string, host = "127.0.0.1") => `postgresql://u:p@${host}:5432/${db}`;

  it("accepts a local *_perf database when APP_ENV is local", () => {
    expect(() => assertPerfDatabase({ appEnv: "local", databaseUrl: url("perfume_shop_perf") })).not.toThrow();
    expect(() => assertPerfDatabase({ appEnv: "local", databaseUrl: url("perfume_shop_perf", "localhost") })).not.toThrow();
  });

  it("refuses staging and production, an application database and a remote host", () => {
    expect(() => assertPerfDatabase({ appEnv: "staging", databaseUrl: url("perfume_shop_perf") })).toThrow(/APP_ENV=local/);
    expect(() => assertPerfDatabase({ appEnv: "production", databaseUrl: url("perfume_shop_perf") })).toThrow(/APP_ENV=local/);
    expect(() => assertPerfDatabase({ appEnv: undefined, databaseUrl: url("perfume_shop_perf") })).toThrow(/APP_ENV=local/);
    expect(() => assertPerfDatabase({ appEnv: "local", databaseUrl: url("perfume_shop") })).toThrow(/_perf/);
    expect(() => assertPerfDatabase({ appEnv: "local", databaseUrl: url("perfume_shop_perf", "db.example.com") })).toThrow(/local host/);
    expect(() => assertPerfDatabase({ appEnv: "local", databaseUrl: undefined })).toThrow(/URL/);
  });
});

describe("gzipBytes", () => {
  it("measures compressed size, far below the raw size for repetitive text", () => {
    const raw = Buffer.from("abcdefgh".repeat(10_000));
    expect(gzipBytes(raw)).toBeLessThan(raw.length / 50);
    expect(gzipBytes(raw)).toBeGreaterThan(0);
  });
});
