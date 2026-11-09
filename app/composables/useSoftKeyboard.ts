import { createSharedComposable, useActiveElement } from "@vueuse/core";
import { isTextEntry } from "~/utils/text-entry";

/**
 * Whether the phone's on-screen keyboard is (most likely) up over the page: a text field outside a
 * dialog has focus. Browsers expose no keyboard event, and the viewport only shrinks on some of them,
 * so focus is the reliable signal. Fields inside a dialog are left out: the dialog already covers the
 * page's bars, and a bar hidden under it could not take back focus when the dialog closes.
 * Always false on the server and before hydration.
 */
export const useSoftKeyboard = createSharedComposable(() => {
  const active = useActiveElement();
  const open = computed(() => isTextEntry(active.value) && !active.value?.closest('[role="dialog"], [role="alertdialog"]'));
  return { open };
});
