<script setup lang="ts">
import { IconChevronDown } from "@tabler/icons-vue";
import { SHOP_SORTS, type ShopSort } from "~~/shared/schemas/shop-query";
import { Sheet, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "~/components/ui/sheet";

// The phone sort control: a chip showing the current sort that opens a bottom sheet with the seven
// sorts as a single-choice list (`radiogroup`). Choosing an option applies it and closes the sheet.
// Same Reka dialog behaviour as the filter drawer (focus trap, Esc, scroll lock, focus return).
const props = defineProps<{ sort: ShopSort }>();
const emit = defineEmits<{ change: [sort: ShopSort] }>();
const { t } = useI18n();
const ORDER: readonly ShopSort[] = ["suggested", "popular", "bestseller", "cheapest", "expensive", "newest", "oldest"];
const label = (sort: ShopSort) => t(`shop.catalog.sort.${sort}`);
const open = ref(false);
const group = ref<HTMLElement | null>(null);
const isSort = (value: string): value is ShopSort => (SHOP_SORTS as readonly string[]).includes(value);

function choose(sort: ShopSort) {
  if (sort !== props.sort) emit("change", sort);
  open.value = false;
}
// Arrow keys move focus along the options (the checked option is the tab stop); Space/Enter chooses.
function onKeydown(event: KeyboardEvent) {
  const keys = ["ArrowDown", "ArrowUp", "ArrowRight", "ArrowLeft", "Home", "End"];
  if (!keys.includes(event.key)) return;
  const options = [...(group.value?.querySelectorAll<HTMLElement>("[role='radio']") ?? [])];
  const index = options.indexOf(document.activeElement as HTMLElement);
  if (index < 0) return;
  event.preventDefault();
  const last = options.length - 1;
  const next = event.key === "Home" ? 0 : event.key === "End" ? last : ["ArrowDown", "ArrowRight"].includes(event.key) ? (index === last ? 0 : index + 1) : index === 0 ? last : index - 1;
  options[next]?.focus();
}
</script>

<template>
  <Sheet v-model:open="open">
    <SheetTrigger as-child>
      <button
        data-slot="shop-sort-open"
        type="button"
        :aria-label="`${t('shop.catalog.sort.label')}: ${label(sort)}`"
        class="bg-shop-surface border-shop-line text-shop-ink hover:bg-shop-soft focus-visible:ring-shop-ring ring-offset-shop-bg rounded-shop-pill inline-flex items-center gap-2 border py-2.5 ps-4 pe-3.5 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
      >
        <span aria-hidden="true">{{ label(sort) }}</span>
        <IconChevronDown aria-hidden="true" class="size-5" />
      </button>
    </SheetTrigger>
    <SheetContent
      side="bottom"
      :show-close-button="false"
      data-slot="shop-sort-sheet"
      class="bg-shop-surface text-shop-ink border-shop-line rounded-t-shop-panel max-h-[90dvh] gap-0 p-0 pb-4"
    >
      <div aria-hidden="true" class="bg-shop-line mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full" />
      <SheetTitle class="text-shop-ink px-4 pt-3 pb-2 text-lg font-semibold">{{ t("shop.catalog.sort.label") }}</SheetTitle>
      <SheetDescription class="sr-only">{{ t("shop.catalog.mobile.sortHelp") }}</SheetDescription>
      <div ref="group" role="radiogroup" :aria-label="t('shop.catalog.sort.label')" class="flex flex-col py-1" @keydown="onKeydown">
        <button
          v-for="option in ORDER"
          :key="option"
          type="button"
          role="radio"
          :aria-checked="option === sort"
          :tabindex="option === sort ? 0 : -1"
          :data-slot="`shop-sort-option-${option}`"
          class="focus-visible:bg-shop-soft focus-visible:ring-shop-ring flex items-center justify-between px-4 py-3 text-start text-sm outline-none focus-visible:ring-2 focus-visible:ring-inset"
          :class="option === sort ? 'bg-shop-soft font-semibold' : 'font-normal'"
          @click="isSort(option) && choose(option)"
        >
          {{ label(option) }}
          <span v-if="option === sort" aria-hidden="true" class="bg-shop-inverse size-2 rounded-full" />
        </button>
      </div>
    </SheetContent>
  </Sheet>
</template>
