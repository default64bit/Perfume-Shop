import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { effectScope, ref, type EffectScope } from "vue";
import { useCarouselAutoplay } from "~/composables/useCarouselAutoplay";

let scope: EffectScope;
function stubReducedMotion(reduce: boolean) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: reduce && query.includes("prefers-reduced-motion"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
  }));
}
function setHidden(hidden: boolean) {
  Object.defineProperty(document, "visibilityState", { value: hidden ? "hidden" : "visible", configurable: true });
  document.dispatchEvent(new Event("visibilitychange"));
}
function setup(active = true) {
  const advance = vi.fn();
  const enabled = ref(active);
  const autoplay = scope.run(() => useCarouselAutoplay({ advance, active: enabled, intervalMs: 4000 }))!;
  return { advance, enabled, autoplay };
}
const tick = async (ms: number) => {
  await vi.advanceTimersByTimeAsync(ms);
};

describe("useCarouselAutoplay", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    stubReducedMotion(false);
    setHidden(false);
    scope = effectScope();
  });
  afterEach(() => {
    scope.stop();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("advances once every four seconds while active", async () => {
    const { advance } = setup();
    await tick(3999);
    expect(advance).not.toHaveBeenCalled();
    await tick(1);
    expect(advance).toHaveBeenCalledTimes(1);
    await tick(8000);
    expect(advance).toHaveBeenCalledTimes(3);
  });

  it("does nothing until the carousel is active (hydrated and scrollable)", async () => {
    const { advance, enabled } = setup(false);
    await tick(10_000);
    expect(advance).not.toHaveBeenCalled();
    enabled.value = true;
    await tick(4000);
    expect(advance).toHaveBeenCalledTimes(1);
  });

  it("pauses while hovered and resumes on leave", async () => {
    const { advance, autoplay } = setup();
    autoplay.handlers.onPointerEnter();
    await tick(12_000);
    expect(advance).not.toHaveBeenCalled();
    autoplay.handlers.onPointerLeave();
    await tick(4000);
    expect(advance).toHaveBeenCalledTimes(1);
  });

  it("pauses while focus is inside and resumes when focus leaves the carousel", async () => {
    const { advance, autoplay } = setup();
    const inside = document.createElement("div");
    const outside = document.createElement("div");
    const root = document.createElement("div");
    root.append(inside);
    autoplay.handlers.onFocusIn();
    await tick(8000);
    expect(advance).not.toHaveBeenCalled();
    autoplay.handlers.onFocusOut({ currentTarget: root, relatedTarget: inside } as unknown as FocusEvent); // moved within
    await tick(8000);
    expect(advance).not.toHaveBeenCalled();
    autoplay.handlers.onFocusOut({ currentTarget: root, relatedTarget: outside } as unknown as FocusEvent); // left
    await tick(4000);
    expect(advance).toHaveBeenCalledTimes(1);
  });

  it("pauses during touch interaction", async () => {
    const { advance, autoplay } = setup();
    autoplay.handlers.onTouchStart();
    await tick(9000);
    expect(advance).not.toHaveBeenCalled();
    autoplay.handlers.onTouchEnd();
    await tick(4000);
    expect(advance).toHaveBeenCalledTimes(1);
  });

  it("pauses while the tab is hidden", async () => {
    const { advance } = setup();
    setHidden(true);
    await tick(9000);
    expect(advance).not.toHaveBeenCalled();
    setHidden(false);
    await tick(4000);
    expect(advance).toHaveBeenCalledTimes(1);
  });

  it("stops and resumes through the user's Pause/Play toggle and reports polite announcements only while off", async () => {
    const { advance, autoplay } = setup();
    expect(autoplay.live.value).toBe("off");
    autoplay.toggle();
    expect(autoplay.userPaused.value).toBe(true);
    expect(autoplay.live.value).toBe("polite");
    await tick(9000);
    expect(advance).not.toHaveBeenCalled();
    autoplay.toggle();
    expect(autoplay.live.value).toBe("off");
    await tick(4000);
    expect(advance).toHaveBeenCalledTimes(1);
  });

  it("never autoplays under reduced motion, announces politely and hides the Pause/Play control", async () => {
    stubReducedMotion(true);
    const { advance, autoplay } = setup();
    await tick(20_000);
    expect(advance).not.toHaveBeenCalled();
    expect(autoplay.live.value).toBe("polite");
    expect(autoplay.canAutoplay.value).toBe(false);
  });
});
