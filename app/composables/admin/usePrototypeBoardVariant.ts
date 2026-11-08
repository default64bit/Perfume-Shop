// PROTOTYPE (throwaway, branch prototype/admin-orders-board): which Board design is on screen, picked with
// `?variant=A|B` or the floating bar. Kept in shared state because the Orders page rebuilds its query.
// Round 2 (owner references): A follows the first reference (plain lanes, dot headers, tilted drag),
// B the second (tinted, outlined lanes). Cards are the same per-state cards in both.
export const PROTOTYPE_BOARD_VARIANTS = [
  { key: "A", name: "Plain lanes, dot headers" },
  { key: "B", name: "Tinted outlined lanes" },
] as const;
export type PrototypeBoardVariant = (typeof PROTOTYPE_BOARD_VARIANTS)[number]["key"];

export function usePrototypeBoardVariant() {
  const route = useRoute();
  const fromUrl = () => {
    const value = String(route.query.variant ?? "").toUpperCase();
    return PROTOTYPE_BOARD_VARIANTS.some((v) => v.key === value) ? (value as PrototypeBoardVariant) : undefined;
  };
  const variant = useState<PrototypeBoardVariant>("prototype-board-variant", () => fromUrl() ?? "A");
  watch(
    () => route.query.variant,
    () => {
      const next = fromUrl();
      if (next) variant.value = next;
    },
  );
  return variant;
}
