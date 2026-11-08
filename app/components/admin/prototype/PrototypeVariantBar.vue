<script setup lang="ts">
// PROTOTYPE (throwaway): floating bottom bar that cycles the Board variants and toggles the fulfillment
// permission. Dev builds only.
import { IconChevronLeft, IconChevronRight } from "@tabler/icons-vue";
import { PROTOTYPE_BOARD_VARIANTS, usePrototypeBoardVariant } from "~/composables/admin/usePrototypeBoardVariant";

const canFulfill = defineModel<boolean>("canFulfill", { required: true });
const variant = usePrototypeBoardVariant();
const route = useRoute();
const router = useRouter();
const index = computed(() => PROTOTYPE_BOARD_VARIANTS.findIndex((v) => v.key === variant.value));
const current = computed(() => PROTOTYPE_BOARD_VARIANTS[index.value] ?? PROTOTYPE_BOARD_VARIANTS[0]);
function step(delta: number) {
  const n = PROTOTYPE_BOARD_VARIANTS.length;
  const next = PROTOTYPE_BOARD_VARIANTS[(index.value + delta + n) % n]!.key;
  variant.value = next;
  void router.replace({ query: { ...route.query, variant: next } });
}
function onKey(event: KeyboardEvent) {
  const el = event.target as HTMLElement | null;
  if (el?.closest("input, textarea, select, [contenteditable], [role=menu], [role=listbox], [role=dialog], [aria-roledescription=carousel]")) return;
  if (event.key === "ArrowLeft") step(-1);
  else if (event.key === "ArrowRight") step(1);
}
onMounted(() => window.addEventListener("keydown", onKey));
onBeforeUnmount(() => window.removeEventListener("keydown", onKey));
const enabled = import.meta.dev;
</script>

<template>
  <div
    v-if="enabled"
    dir="ltr"
    class="fixed bottom-4 left-1/2 z-50 flex -translate-x-1/2 items-center gap-1 rounded-full bg-black px-2 py-1.5 text-sm text-white shadow-2xl ring-2 ring-yellow-400"
  >
    <button type="button" class="rounded-full p-1 hover:bg-white/20" aria-label="Previous variant" @click="step(-1)">
      <IconChevronLeft class="size-4" />
    </button>
    <span class="min-w-60 px-2 text-center font-mono">PROTOTYPE {{ current.key }} · {{ current.name }}</span>
    <button type="button" class="rounded-full p-1 hover:bg-white/20" aria-label="Next variant" @click="step(1)">
      <IconChevronRight class="size-4" />
    </button>
    <label class="ms-2 flex items-center gap-1 border-s border-white/30 ps-3 font-mono text-xs">
      <input v-model="canFulfill" type="checkbox" class="accent-yellow-400" />
      manage-order-fulfillment
    </label>
  </div>
</template>
