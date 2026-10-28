<script setup lang="ts">
import { IconChevronLeft, IconChevronRight } from "@tabler/icons-vue";
import { formatToman } from "~~/shared/utils/mega-menu";
import ShopPriceRow from "~/components/shop/ShopPriceRow.vue";
import { Carousel, CarouselContent, CarouselItem } from "~/components/ui/carousel";

// "Bottle size, in Toman" (shop-page spec "Bottle size selection"): one native radio group, so arrow
// keys and screen-reader semantics come from the platform. Options sit in a touch-drag shadcn
// carousel (free drag, locale direction) with flanking prev/next controls outside the track so
// they never cover the chips; each control disables when that direction has no more scroll. The
// selected chip scrolls into view. Sizes are dimmed and cannot be chosen for an unavailable perfume.
const props = defineProps<{
  sizes: { ml: number; priceToman: number; listPriceToman?: number }[];
  /** The winning Promotion's percentage, shared by every size of an all-products Promotion. */
  percentage?: number | null;
  disabled?: boolean;
  name: string;
}>();
const selected = defineModel<number | null>({ required: true });

const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const dir = computed(() => (locale.value === "en" ? "ltr" : "rtl"));
const options = computed(() => pillCarouselOptions(dir.value));
const selectedIndex = computed(() => props.sizes.findIndex((size) => size.ml === selected.value));
const scroll = useActivePillScroll(selectedIndex, dir.value);

const arrowClass =
  "border-shop-line bg-shop-surface text-shop-ink hover:bg-shop-soft focus-visible:ring-shop-ring ring-offset-shop-bg rounded-shop-pill inline-grid size-8 shrink-0 place-items-center border outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-40";
</script>

<template>
  <fieldset data-slot="perfume-sizes" class="m-0 flex min-w-0 flex-col gap-2 border-0 p-0" :disabled="disabled">
    <legend class="text-shop-muted mb-2 p-0 text-[13px] font-medium">{{ t("shop.perfume.sizes.label") }}</legend>
    <Carousel
      v-slot="{ canScrollPrev, canScrollNext, scrollPrev, scrollNext }"
      :key="dir"
      :opts="options"
      class="outline-none"
      @init-api="scroll.onInit"
    >
      <div class="flex items-center gap-1">
        <button
          type="button"
          data-slot="perfume-sizes-prev"
          :class="arrowClass"
          :disabled="!canScrollPrev"
          :aria-label="t('shop.perfume.sizes.prev')"
          @click="scrollPrev"
        >
          <IconChevronLeft aria-hidden="true" class="size-4 rtl:rotate-180" />
        </button>
        <div class="min-w-0 flex-1">
          <CarouselContent class="-ms-2">
            <CarouselItem v-for="size in sizes" :key="size.ml" class="basis-auto ps-2">
              <!-- Radio is sr-only (not a full-size hit target): Embla skips drag when the
                   pointer target is an INPUT. The wrapping label keeps the chip clickable;
                   Embla's post-drag click preventDefault stops accidental selection. -->
              <label
                data-slot="perfume-size"
                class="border-shop-line bg-shop-surface rounded-shop-card has-checked:border-shop-ink has-checked:bg-shop-soft has-focus-visible:ring-shop-ring relative flex cursor-pointer items-center justify-between gap-4 border px-4 py-3 text-sm whitespace-nowrap has-focus-visible:ring-2 lg:flex-col lg:items-start lg:gap-0.5 lg:rounded-xl lg:px-4 lg:py-2.5"
                :class="disabled ? 'cursor-not-allowed opacity-50' : ''"
                @keydown.stop
              >
                <input
                  v-model="selected"
                  type="radio"
                  :name="`size-${props.name}`"
                  :value="size.ml"
                  :disabled="disabled"
                  :aria-label="t('shop.perfume.sizes.optionLabel', { ml: formatToman(size.ml, digits), price: formatToman(size.priceToman, digits) })"
                  class="sr-only"
                >
                <span class="text-shop-ink font-medium">{{ t("shop.perfume.sizes.option", { ml: formatToman(size.ml, digits) }) }}</span>
                <ShopPriceRow v-if="!disabled" class="text-shop-muted" :unit-toman="size.priceToman" :list-toman="size.listPriceToman ?? size.priceToman" :percentage="percentage" />
              </label>
            </CarouselItem>
          </CarouselContent>
        </div>
        <button
          type="button"
          data-slot="perfume-sizes-next"
          :class="arrowClass"
          :disabled="!canScrollNext"
          :aria-label="t('shop.perfume.sizes.next')"
          @click="scrollNext"
        >
          <IconChevronRight aria-hidden="true" class="size-4 rtl:rotate-180" />
        </button>
      </div>
    </Carousel>
  </fieldset>
</template>
