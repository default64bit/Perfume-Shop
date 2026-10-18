import { storeToRefs } from "pinia";
import { useSignInDialogStore } from "~/stores/sign-in-dialog";

/** The only entry point for opening the sign-in dialog (storefront-shell spec). */
export function useSignInDialog() {
  const store = useSignInDialogStore();
  const { isOpen } = storeToRefs(store);
  onMounted(() => store.restore());

  return {
    isOpen,
    intent: computed(() => store.intent),
    open: store.open,
    close: store.close,
    takeIntent: store.takeIntent,
    clearIntent: store.clearIntent,
  };
}
