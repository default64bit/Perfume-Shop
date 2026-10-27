<script setup lang="ts">
import { IconChevronLeft, IconChevronRight } from "@tabler/icons-vue";

// Prototype chrome. Forced LTR so the left key and the left button both mean "previous variant".
defineProps<{ label: string; stateLine: string }>();
const emit = defineEmits<{ prev: []; next: [] }>();
const dev = import.meta.dev;

function onKeydown(event: KeyboardEvent) {
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  const target = event.target;
  if (!(target instanceof Element)) return;
  if (target.closest("input, textarea, select, [contenteditable='true'], [data-slot='carousel']")) return;
  event.preventDefault();
  if (event.key === "ArrowLeft") emit("prev");
  else emit("next");
}

onMounted(() => window.addEventListener("keydown", onKeydown));
onBeforeUnmount(() => window.removeEventListener("keydown", onKeydown));
</script>

<template>
  <div
    v-if="dev"
    dir="ltr"
    data-prototype="switcher"
    class="bg-shop-inverse text-shop-inverse-ink shadow-shop-xl fixed bottom-28 left-1/2 z-50 flex w-max max-w-[calc(100%-2rem)] -translate-x-1/2 flex-col gap-1 rounded-3xl px-2 py-2 lg:bottom-6"
  >
    <p class="px-2 text-[10px] tracking-[0.14em] uppercase opacity-60">Prototype</p>
    <div class="flex items-center gap-1">
      <button
        type="button"
        class="hover:bg-shop-inverse-ink/10 grid size-9 place-items-center rounded-full"
        aria-label="Previous variant"
        @click="emit('prev')"
      >
        <IconChevronLeft aria-hidden="true" class="size-5" />
      </button>
      <p class="min-w-0 px-2 text-center text-sm font-semibold">{{ label }}</p>
      <button
        type="button"
        class="hover:bg-shop-inverse-ink/10 grid size-9 place-items-center rounded-full"
        aria-label="Next variant"
        @click="emit('next')"
      >
        <IconChevronRight aria-hidden="true" class="size-5" />
      </button>
    </div>
    <p class="px-3 pb-1 text-center text-[11px] opacity-75">{{ stateLine }}</p>
  </div>
</template>
