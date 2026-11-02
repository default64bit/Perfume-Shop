/** The physical edges the hitbox reports. */
export type PhysicalEdge = "left" | "right" | "top" | "bottom";
export type Placement = "before" | "after";

/**
 * Maps the hitbox's closest physical edge to "before" or "after" in reading order, using the container's direction
 * (ADR-0032): the left edge is "before" in LTR and "after" in RTL; top is always before and bottom always after.
 */
export function placementFromEdge(edge: PhysicalEdge | null, dir: "ltr" | "rtl"): Placement {
  if (edge === "top") return "before";
  if (edge === "bottom") return "after";
  if (edge === "left") return dir === "rtl" ? "after" : "before";
  return dir === "rtl" ? "before" : "after";
}

/**
 * Moves the item with `key` next to the item with `targetKey`. `floor` is the first index a moved item may take
 * (a locked first item holds 0). Returns null when nothing changes (same item, unknown key, or the same place).
 */
export function placeNextTo<T extends { key: string }>(items: readonly T[], key: string, targetKey: string, placement: Placement, floor = 0): { items: T[]; position: number } | null {
  const from = items.findIndex((item) => item.key === key);
  const target = items.findIndex((item) => item.key === targetKey);
  if (from === -1 || target === -1 || from === target) return null;
  const rest = items.filter((item) => item.key !== key);
  const at = rest.findIndex((item) => item.key === targetKey) + (placement === "after" ? 1 : 0);
  const to = Math.max(floor, at);
  if (to === from) return null;
  rest.splice(to, 0, items[from]!);
  return { items: rest, position: to + 1 };
}
