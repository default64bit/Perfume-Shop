// @vitest-environment node
import { createContext, runInContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { bundleAdminWorker } from "../../../scripts/admin-worker/bundle";
import { registerLifecycle } from "../../../shared/admin-worker/lifecycle";
import type { WorkerEventLike, WorkerScopeLike } from "../../../shared/admin-worker/scope";

function fakeScope() {
  const listeners = new Map<string, (event: WorkerEventLike) => void>();
  const calls: string[] = [];
  const scope: WorkerScopeLike = {
    addEventListener: (type, listener) => void listeners.set(type, listener),
    skipWaiting: async () => void calls.push("skipWaiting"),
    clients: { claim: async () => void calls.push("claim") },
  };
  return { scope, listeners, calls };
}

describe("lifecycle module", () => {
  it("takes over at once on install and claims open pages on activate", async () => {
    const { scope, listeners, calls } = fakeScope();
    registerLifecycle(scope);
    for (const type of ["install", "activate"]) {
      let pending: Promise<unknown> | undefined;
      listeners.get(type)!({ waitUntil: (promise) => void (pending = promise) });
      await pending;
    }
    expect(calls).toEqual(["skipWaiting", "claim"]);
  });
});

describe("the built worker script", () => {
  const source = bundleAdminWorker();

  it("has no fetch listener and no Cache Storage use", () => {
    expect(source).not.toMatch(/["']fetch["']/);
    expect(source).not.toMatch(/\bcaches\b|CacheStorage|\bcache\.(put|add|match)/);
  });

  it("runs in a worker-like global, listening for install, activate, push and notificationclick only", () => {
    const types: string[] = [];
    const self = {
      addEventListener: (type: string) => void types.push(type),
      skipWaiting: async () => undefined,
      clients: { claim: async () => undefined },
    };
    runInContext(source, createContext({ self }));
    expect(types).toEqual(["install", "activate", "push", "notificationclick"]);
  });

  it("contains no absolute paths of the build machine", () => {
    expect(source).not.toContain("/home/");
  });
});
