import { useHeaderOverlayStore, type HeaderOverlayId } from "~/stores/header-overlay";

/**
 * A v-model:open binding for a header overlay that takes part in the one-at-a-time rule. The local
 * ref owns the open state (so the primitive stays in its normal controlled flow); the store only
 * mirrors it and closes this overlay when a different one opens.
 */
export function useHeaderOverlay(id: HeaderOverlayId) {
  const overlays = useHeaderOverlayStore();
  const open = ref(false);
  watch(open, (value) => (value ? overlays.open(id) : overlays.close(id)));
  watch(
    () => overlays.active,
    (active) => {
      if (active !== id) open.value = false;
    },
  );
  return open;
}
