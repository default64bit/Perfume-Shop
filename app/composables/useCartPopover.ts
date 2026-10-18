import { useHeaderOverlayStore } from "~/stores/header-overlay";

/** Open state of the header cart popover; the later cart effort drives it from add-to-cart. */
export function useCartPopover() {
  const overlays = useHeaderOverlayStore();
  const isOpen = computed({
    get: () => overlays.active === "cart",
    set: (value: boolean) => (value ? overlays.open("cart") : overlays.close("cart")),
  });
  return {
    isOpen,
    open: () => overlays.open("cart"),
    close: () => overlays.close("cart"),
    toggle: () => (isOpen.value = !isOpen.value),
  };
}
