<script setup lang="ts">
// Storefront overlay that is a centered 480 px dialog at `lg` (1024 px) and up and a bottom drawer
// below it (the shop filter-drawer pattern), on one Reka dialog, so the focus trap, Esc, scroll
// lock and aria-modal behaviour are the same in both modes. Used by the profile forms (Add address,
// Add balance, the phone-change steps); the caller owns the title, description, body and footer.
//
// It composes the `ui/dialog` root, title, description and close, but draws its own overlay and
// content from Reka: the shadcn `DialogContent` hard-wires an admin-styled overlay, and the
// storefront scrim is the shared `--shop-scrim` with `--shop-scrim-blur`. Tokens come from the
// `html[data-surface="storefront"]` scope, so the portaled content follows the surface and theme.
// Focus goes to the first field of the body when one exists (otherwise Reka's default), and returns
// to the element that opened the dialog when it closes.
import { IconX } from "@tabler/icons-vue";
import { useMediaQuery } from "@vueuse/core";
import { DialogContent, DialogOverlay, DialogPortal } from "reka-ui";
import type { HTMLAttributes } from "vue";
import { Dialog, DialogClose, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

const props = defineProps<{
  open: boolean;
  title: string;
  description: string;
  /** Accessible name of the close button (already localized by the caller). */
  closeLabel: string;
  /** The body scrolls and may hold nothing focusable (read-only content): make it a focusable, named region so the keyboard can scroll it. */
  readonlyBody?: boolean;
  class?: HTMLAttributes["class"];
}>();
const emit = defineEmits<{ "update:open": [value: boolean] }>();

const isDesktop = useMediaQuery("(min-width: 1024px)");
const mode = computed(() => (isDesktop.value ? "dialog" : "drawer"));

const contentClass = computed(() =>
  cn(
    "bg-shop-popover text-shop-popover-foreground border-shop-line shadow-shop-xl fixed z-50 flex flex-col outline-none data-open:animate-in data-closed:animate-out",
    mode.value === "dialog"
      ? "inset-x-0 top-1/2 mx-auto max-h-[calc(100dvh-2rem)] w-[min(480px,calc(100vw-2rem))] -translate-y-1/2 rounded-shop-panel border p-6 data-open:fade-in-0 data-open:zoom-in-95 data-closed:fade-out-0 data-closed:zoom-out-95"
      : "inset-x-0 bottom-0 max-h-[90dvh] rounded-t-shop-panel border border-b-0 data-open:slide-in-from-bottom-10 data-closed:slide-out-to-bottom-10",
    props.class,
  ),
);

// Reka restores focus only for a DialogTrigger, so remember the opener ourselves. The watcher is
// synchronous so it reads the focused element before the dialog moves focus.
let opener: HTMLElement | null = null;
watch(
  () => props.open,
  (isOpen) => {
    if (isOpen && import.meta.client) opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  },
  { flush: "sync" },
);

function restoreFocus(event: Event) {
  const target = opener;
  opener = null;
  if (target?.isConnected) {
    event.preventDefault();
    target.focus();
  }
}

function focusFirstField(event: Event) {
  const root = (event.currentTarget as HTMLElement | null) ?? null;
  const field = root?.querySelector<HTMLElement>(
    '[data-slot="responsive-dialog-body"] :is(input:not([type="hidden"]):not([disabled]), textarea:not([disabled]), select:not([disabled]))',
  );
  if (field) {
    event.preventDefault();
    field.focus();
  }
}
</script>

<template>
  <Dialog :open="open" @update:open="emit('update:open', $event)">
    <DialogPortal>
      <DialogOverlay
        data-slot="responsive-dialog-overlay"
        class="bg-shop-scrim fixed inset-0 z-50 backdrop-blur-(--shop-scrim-blur) duration-100 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0"
      />
      <DialogContent
        data-slot="responsive-dialog"
        :data-mode="mode"
        :class="contentClass"
        @open-auto-focus="focusFirstField"
        @close-auto-focus="restoreFocus"
      >
        <div v-if="mode === 'drawer'" data-slot="responsive-dialog-handle" aria-hidden="true" class="bg-shop-line mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full" />
        <div class="flex shrink-0 items-start justify-between gap-4" :class="mode === 'drawer' ? 'px-4 pt-3 pb-3' : undefined">
          <div class="min-w-0">
            <DialogTitle class="text-shop-ink text-lg leading-snug font-semibold">{{ title }}</DialogTitle>
            <DialogDescription class="text-shop-muted mt-1 text-[13px] leading-snug">{{ description }}</DialogDescription>
          </div>
          <DialogClose as-child>
            <button
              data-slot="responsive-dialog-close"
              type="button"
              :aria-label="closeLabel"
              class="bg-shop-soft text-shop-ink focus-visible:ring-shop-ring grid size-8 shrink-0 place-items-center rounded-full outline-none hover:opacity-80 focus-visible:ring-2"
            >
              <IconX aria-hidden="true" class="size-4" />
            </button>
          </DialogClose>
        </div>
        <div
          data-slot="responsive-dialog-body"
          class="focus-visible:ring-shop-ring min-h-0 flex-1 overflow-y-auto outline-none focus-visible:ring-2"
          :class="mode === 'drawer' ? 'px-4 pb-4' : 'mt-4'"
          :tabindex="readonlyBody ? 0 : undefined"
          :role="readonlyBody ? 'region' : undefined"
          :aria-label="readonlyBody ? title : undefined"
        >
          <slot />
        </div>
        <footer
          v-if="$slots.footer"
          data-slot="responsive-dialog-footer"
          :class="mode === 'drawer' ? 'border-shop-line bg-shop-popover shrink-0 border-t px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]' : 'mt-4 shrink-0'"
        >
          <slot name="footer" />
        </footer>
      </DialogContent>
    </DialogPortal>
  </Dialog>
</template>
