// PROTOTYPE (throwaway, branch prototype/admin-orders-board): which Board design is on screen, picked with
// `?variant=A|B` or the floating bar. Kept in shared state because the Orders page rebuilds its query.
// Round 2 (owner references): A follows the first reference (plain lanes, dot headers, tilted drag),
// B the second (tinted, outlined lanes). Round 3: the owner picked A, with state icons for the dots and a
// top-bar drag handle; B is gone (it stays in this branch's history).
export const PROTOTYPE_BOARD_VARIANTS = [{ key: "A", name: "Plain lanes, icon headers, handle bar" }] as const;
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
