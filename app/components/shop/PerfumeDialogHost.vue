<script setup lang="ts">
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { perfumeSlugOfPath } from "~~/shared/utils/perfume-dialog";
import { usePerfumeDialogStore } from "~/stores/perfume-dialog";

// The single host of the product dialog, mounted once in the default layout (shop-page spec "Product
// dialog over the shop grid"). The source of truth is the router's history entry (through the store),
// not a boolean this component owns: X, Esc and an outside click only ask for `close()`, which goes
// back the entry's depth, and the dialog follows the route. It reads `useRouter().currentRoute`, not
// `useRoute()`, because while the shop stays rendered behind it `useRoute()` keeps the shop's route.
const store = usePerfumeDialogStore();
const dialog = usePerfumeDialog();
const currentRoute = useRouter().currentRoute;

// Kept while the dialog animates out: the route is already the shop by then and the store is closed.
const slug = ref<string | null>(null);
const openerId = ref<string | null>(null);
watch(
  () => (store.isOpen ? perfumeSlugOfPath(currentRoute.value.path) : null),
  (next) => {
    if (next) slug.value = next;
  },
  { immediate: true },
);
watch(
  () => store.opener,
  (next) => {
    if (next) openerId.value = next;
  },
  { immediate: true },
);

const open = computed({
  get: () => store.isOpen,
  set: (value: boolean) => {
    if (!value) dialog.close();
  },
});

/** Focus returns to the card that opened the dialog (an explicit id: Safari does not focus clicked buttons). */
function restoreFocus(event: Event) {
  event.preventDefault();
  const id = openerId.value;
  const card = id ? document.querySelector<HTMLElement>(`[data-perfume-opener="${CSS.escape(id)}"]`) : null;
  // The card is already where the shopper left it: focusing it must not move the page.
  if (card) card.focus({ preventScroll: true });
  else document.querySelector<HTMLElement>("[data-page='shop'] h1")?.focus();
  openerId.value = null;
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent
      :show-close-button="false"
      data-slot="perfume-dialog"
      class="max-h-[calc(100dvh-2rem)] w-[min(820px,calc(100vw-2rem))] max-w-none gap-0 overflow-y-auto overscroll-contain rounded-none border-0 bg-transparent p-0 shadow-none sm:max-w-none"
      @close-auto-focus="restoreFocus"
    >
      <PerfumeDialogContent v-if="slug" :key="slug" :slug="slug" />
    </DialogContent>
  </Dialog>
</template>
