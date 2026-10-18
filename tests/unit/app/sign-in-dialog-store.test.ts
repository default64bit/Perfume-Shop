import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPinia, setActivePinia } from "pinia";
import { useSignInDialogStore } from "~/stores/sign-in-dialog";
import { INTENT_STORAGE_KEY, INTENT_TTL_MS } from "~~/shared/utils/sign-in-intent";

const favorite = { kind: "favorite" as const, payload: { perfumeId: "p1" }, returnPath: "/perfume/x" };
const NOW = new Date("2026-10-18T12:00:00Z");

describe("sign-in dialog store", () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    setActivePinia(createPinia());
  });
  afterEach(() => vi.useRealTimers());

  it("opens and closes", () => {
    const store = useSignInDialogStore();
    expect(store.isOpen).toBe(false);
    store.open();
    expect(store.isOpen).toBe(true);
    store.close();
    expect(store.isOpen).toBe(false);
  });

  it("stores an intent with a timestamp and mirrors it in sessionStorage", () => {
    const store = useSignInDialogStore();
    store.open({ intent: favorite });
    expect(store.activeIntent()).toEqual({ ...favorite, createdAt: NOW.getTime() });
    expect(JSON.parse(sessionStorage.getItem(INTENT_STORAGE_KEY)!)).toMatchObject({ kind: "favorite" });
  });

  it("drops an earlier intent when opened without one (a plain Login runs nothing)", () => {
    const store = useSignInDialogStore();
    store.open({ intent: favorite });
    store.open();
    expect(store.activeIntent()).toBeNull();
    expect(sessionStorage.getItem(INTENT_STORAGE_KEY)).toBeNull();
  });

  it("clears the intent on dismissal but keeps it when the visitor signed in", () => {
    const store = useSignInDialogStore();
    store.open({ intent: favorite });
    store.close("signed-in");
    expect(store.activeIntent()).not.toBeNull();
    store.open({ intent: favorite });
    store.close("dismissed");
    expect(store.activeIntent()).toBeNull();
    expect(sessionStorage.getItem(INTENT_STORAGE_KEY)).toBeNull();
  });

  it("hands an intent out exactly once", () => {
    const store = useSignInDialogStore();
    store.open({ intent: { kind: "checkout", payload: null, returnPath: "/cart" } });
    expect(store.takeIntent()).toMatchObject({ kind: "checkout" });
    expect(store.takeIntent()).toBeNull();
  });

  it("expires a stale intent after 30 minutes", () => {
    const store = useSignInDialogStore();
    store.open({ intent: favorite });
    vi.setSystemTime(new Date(NOW.getTime() + INTENT_TTL_MS - 1));
    expect(store.activeIntent()).not.toBeNull();
    vi.setSystemTime(new Date(NOW.getTime() + INTENT_TTL_MS));
    expect(store.activeIntent()).toBeNull();
    expect(store.takeIntent()).toBeNull();
    expect(store.intent).toBeNull();
  });

  it("restores an intent that survived a reload, once, and ignores a stale one", () => {
    sessionStorage.setItem(INTENT_STORAGE_KEY, JSON.stringify({ ...favorite, createdAt: NOW.getTime() - 1000 }));
    const store = useSignInDialogStore();
    store.restore();
    expect(store.activeIntent()).toMatchObject({ kind: "favorite" });

    setActivePinia(createPinia());
    sessionStorage.setItem(INTENT_STORAGE_KEY, JSON.stringify({ ...favorite, createdAt: NOW.getTime() - INTENT_TTL_MS - 1 }));
    const fresh = useSignInDialogStore();
    fresh.restore();
    expect(fresh.activeIntent()).toBeNull();
    expect(sessionStorage.getItem(INTENT_STORAGE_KEY)).toBeNull();
  });

  it("keeps only dialog state and intent (no remote data)", () => {
    expect(Object.keys(useSignInDialogStore().$state).sort()).toEqual(["intent", "isOpen", "restored"]);
  });
});
