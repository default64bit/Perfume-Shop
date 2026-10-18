import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { useSignInDialogStore } from "~/stores/sign-in-dialog";
import { createIntentRunner } from "~/utils/sign-in-intent-runner";
import { INTENT_TTL_MS } from "~~/shared/utils/sign-in-intent";

const favorite = { kind: "favorite" as const, payload: { perfumeId: "p1" }, returnPath: "/perfume/x" };

describe("sign-in intent runner", () => {
  beforeEach(() => {
    sessionStorage.clear();
    setActivePinia(createPinia());
  });

  it("executes the pending intent once, even when run twice", async () => {
    const store = useSignInDialogStore();
    const runner = createIntentRunner();
    const handler = vi.fn();
    runner.register("favorite", handler);
    store.open({ intent: favorite });
    expect(await runner.run(store)).toEqual({ status: "executed" });
    expect(await runner.run(store)).toEqual({ status: "none" });
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler.mock.calls[0]![0]).toMatchObject(favorite);
    expect(store.intent).toBeNull();
  });

  it("does nothing for a plain Login", async () => {
    const store = useSignInDialogStore();
    store.open();
    expect(await createIntentRunner().run(store)).toEqual({ status: "none" });
  });

  it("drops a stale intent without running it, and says so", async () => {
    vi.useFakeTimers();
    const store = useSignInDialogStore();
    const runner = createIntentRunner();
    const handler = vi.fn();
    runner.register("favorite", handler);
    store.open({ intent: favorite });
    vi.setSystemTime(Date.now() + INTENT_TTL_MS + 1);
    expect(await runner.run(store)).toEqual({ status: "dropped", reason: "stale" });
    expect(handler).not.toHaveBeenCalled();
    expect(store.intent).toBeNull();
    vi.useRealTimers();
  });

  it("drops an intent nobody handles, and clears it", async () => {
    const store = useSignInDialogStore();
    store.open({ intent: favorite });
    expect(await createIntentRunner().run(store)).toEqual({ status: "dropped", reason: "unhandled" });
    expect(store.intent).toBeNull();
  });

  it("drops an intent whose handler throws, rather than retrying it", async () => {
    const store = useSignInDialogStore();
    const runner = createIntentRunner();
    runner.register("favorite", () => {
      throw new Error("boom");
    });
    store.open({ intent: favorite });
    expect(await runner.run(store)).toEqual({ status: "dropped", reason: "failed" });
    expect(store.intent).toBeNull();
  });

  it("stops handling once unregistered", async () => {
    const store = useSignInDialogStore();
    const runner = createIntentRunner();
    const handler = vi.fn();
    const unregister = runner.register("favorite", handler);
    unregister();
    store.open({ intent: favorite });
    expect((await runner.run(store)).status).toBe("dropped");
    expect(handler).not.toHaveBeenCalled();
  });
});
