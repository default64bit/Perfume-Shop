// A sliding-window counter per key, in memory (the single polling loop owns it; a worker restart resets it, which the
// spec accepts). `hit` answers whether this event is allowed, and whether a refusal is the first of its window so the
// bot replies once instead of echoing every attempt.

export type Hit = "allowed" | "limited_first" | "limited";

export function createWindowLimiter(limit: number, windowMs: number, now: () => number = Date.now) {
  const events = new Map<string | number, number[]>();
  const warned = new Map<string | number, number>();
  return {
    hit(key: string | number): Hit {
      const at = now();
      const live = (events.get(key) ?? []).filter((time) => at - time < windowMs);
      if (live.length >= limit) {
        events.set(key, live);
        const lastWarned = warned.get(key);
        if (lastWarned !== undefined && at - lastWarned < windowMs) return "limited";
        warned.set(key, at);
        return "limited_first";
      }
      live.push(at);
      events.set(key, live);
      return "allowed";
    },
  };
}
