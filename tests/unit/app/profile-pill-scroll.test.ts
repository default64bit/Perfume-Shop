import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { effectScope, nextTick, ref, type EffectScope } from "vue";
import { pillCarouselOptions, useActivePillScroll } from "~/composables/useActivePillScroll";

let scope: EffectScope;
beforeEach(() => {
  scope = effectScope();
});
afterEach(() => scope.stop());

const fakeApi = () => ({ scrollTo: vi.fn(), scrollNext: vi.fn(), scrollPrev: vi.fn() });

describe("pillCarouselOptions", () => {
  it("is a free-drag carousel that follows the locale's direction and trims the empty edges", () => {
    expect(pillCarouselOptions("rtl")).toMatchObject({ dragFree: true, direction: "rtl", containScroll: "trimSnaps", align: "center" });
    expect(pillCarouselOptions("ltr")).toMatchObject({ dragFree: true, direction: "ltr" });
  });
});

describe("useActivePillScroll", () => {
  it("jumps the active pill into view as soon as the carousel API is ready", () => {
    const api = fakeApi();
    const active = ref(2);
    const scroll = scope.run(() => useActivePillScroll(active))!;
    scroll.onInit(api as never);
    expect(api.scrollTo).toHaveBeenCalledExactlyOnceWith(2, true);
  });

  it("scrolls to the new active pill when the route changes, animated", async () => {
    const api = fakeApi();
    const active = ref(0);
    const scroll = scope.run(() => useActivePillScroll(active))!;
    scroll.onInit(api as never);
    api.scrollTo.mockClear();
    active.value = 3;
    await nextTick();
    expect(api.scrollTo).toHaveBeenCalledExactlyOnceWith(3, false);
  });

  it("does nothing before the API exists and for a path with no pill", async () => {
    const api = fakeApi();
    const active = ref<number>(1);
    const scroll = scope.run(() => useActivePillScroll(active))!;
    active.value = 2;
    await nextTick();
    expect(api.scrollTo).not.toHaveBeenCalled();
    scroll.onInit(api as never);
    api.scrollTo.mockClear();
    active.value = -1;
    await nextTick();
    expect(api.scrollTo).not.toHaveBeenCalled();
  });

  it("jumps instead of animating under reduced motion", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query.includes("prefers-reduced-motion"), media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }));
    const api = fakeApi();
    const active = ref(0);
    const scroll = scope.run(() => useActivePillScroll(active))!;
    scroll.onInit(api as never);
    api.scrollTo.mockClear();
    active.value = 4;
    await nextTick();
    expect(api.scrollTo).toHaveBeenCalledExactlyOnceWith(4, true);
    vi.unstubAllGlobals();
  });
});

describe("useActivePillScroll arrow keys", () => {
  const key = (name: string) => new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true });

  it("in RTL swaps the arrows before the carousel sees them: ArrowLeft goes forward, ArrowRight back", () => {
    const api = fakeApi();
    const scroll = scope.run(() => useActivePillScroll(ref(0), "rtl"))!;
    scroll.onInit(api as never);
    const left = key("ArrowLeft");
    const stop = vi.spyOn(left, "stopPropagation");
    scroll.onKeydownCapture(left);
    expect(api.scrollNext).toHaveBeenCalledOnce();
    expect(left.defaultPrevented).toBe(true);
    expect(stop).toHaveBeenCalled();
    scroll.onKeydownCapture(key("ArrowRight"));
    expect(api.scrollPrev).toHaveBeenCalledOnce();
  });

  it("in LTR leaves the keys to the carousel and ignores other keys", () => {
    const api = fakeApi();
    const ltr = scope.run(() => useActivePillScroll(ref(0), "ltr"))!;
    ltr.onInit(api as never);
    const left = key("ArrowLeft");
    ltr.onKeydownCapture(left);
    expect(left.defaultPrevented).toBe(false);
    const rtl = scope.run(() => useActivePillScroll(ref(0), "rtl"))!;
    rtl.onInit(api as never);
    const tab = key("Tab");
    rtl.onKeydownCapture(tab);
    expect(tab.defaultPrevented).toBe(false);
    expect(api.scrollNext).not.toHaveBeenCalled();
    expect(api.scrollPrev).not.toHaveBeenCalled();
  });
});
