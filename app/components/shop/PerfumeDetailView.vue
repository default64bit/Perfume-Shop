<script setup lang="ts">
import { IconHeart } from "@tabler/icons-vue";
import type { Component } from "vue";
import type { PerfumeDetail } from "~~/shared/schemas/perfume-detail";
import { useCartMotionStore } from "~/stores/cart-motion";
import { useCartStore } from "~/stores/cart";

// The one perfume view shared by the product dialog and the dedicated page (shop-page spec "Perfume
// detail content"): brand, name, notes line, description, attribute line, optional detail rows,
// bottle sizes, the actions row (Add to cart and the favorite
// heart), then the Reviews card in its slot. The heading element is a prop: the dialog uses its
// dialog title (a component rendering the h2), the dedicated page the page's only h1.
const props = withDefaults(
  defineProps<{
    detail: PerfumeDetail;
    headingTag?: "h1" | "h2" | Component;
  }>(),
  { headingTag: "h1" },
);
defineSlots<{
  /** The dialog's close control, at the inline-end of the brand row. */
  close?: () => unknown;
  /** Replaces the Add to cart button (available perfumes only); receives the selected size. */
  actions?: (props: {
    size: { ml: number; priceToman: number } | null;
  }) => unknown;
  reviews?: () => unknown;
}>();

const { t, locale } = useI18n();
const lang = computed(() => (locale.value === "en" ? "en" : "fa"));
const pick = (value: { fa: string; en: string }) =>
  value[lang.value] || value[lang.value === "en" ? "fa" : "en"];

const name = computed(() => pick(props.detail.name));
const notesLine = computed(() =>
  new Intl.ListFormat(lang.value, { type: "unit", style: "short" }).format(
    props.detail.notes.map((note) => pick(note.name)),
  ),
);
const attributes = computed(() => {
  const gender =
    props.detail.gender === "both" ? "unisex" : props.detail.gender;
  return [
    t(`shop.catalog.filters.category.${gender}`),
    t(`shop.catalog.filters.temperature.${props.detail.temperature}`),
    ...props.detail.occasions.map((occasion) => pick(occasion.name)),
  ].join(t("shop.perfume.attributes.separator"));
});

// Local state, not in the URL. If the chosen size disappears after a refetch, the smallest remaining one is used.
const chosenMl = ref<number | null>(null);
const selectedSize = computed(
  () =>
    props.detail.sizes.find((size) => size.ml === chosenMl.value) ??
    props.detail.sizes[0] ??
    null,
);
const selectedMl = computed({
  get: () => selectedSize.value?.ml ?? null,
  set: (ml) => (chosenMl.value = ml),
});

// Add to cart: the store applies the rules (and toasts a rejected add); only an accepted add flies.
const cart = useCartStore();
const motion = useCartMotionStore();
const gallery = ref<{ $el: Element } | null>(null);
function addToCart() {
  const size = selectedSize.value;
  if (!size) return;
  const outcome = cart.add(props.detail, size.ml);
  if (
    (outcome === "added" || outcome === "incremented") &&
    gallery.value?.$el &&
    props.detail.images[0]
  ) {
    motion.play({
      from: gallery.value.$el,
      imageUrl: props.detail.images[0].url,
    });
  }
}

const { isFavorite, toggle } = useFavorites(computed(() => [props.detail.id]));
const favorited = computed(() => isFavorite(props.detail.id));
</script>

<template>
  <div data-slot="perfume-detail" class="flex flex-col gap-2">
    <article
      class="bg-shop-surface border-shop-line rounded-shop-panel flex flex-col gap-6 border p-4 lg:grid lg:grid-cols-2 lg:items-start lg:gap-8 lg:p-6"
    >
      <PerfumeGallery ref="gallery" :images="detail.images" :name="name" />

      <div class="flex min-w-0 flex-col gap-4">
        <div class="flex flex-col gap-1">
          <div
            class="flex items-center justify-between gap-3"
            :class="$slots.close ? 'min-h-8' : ''"
          >
            <p
              data-slot="perfume-brand"
              class="text-shop-muted text-[13px] font-medium"
            >
              {{ pick(detail.brand) }}
            </p>
            <slot name="close" />
          </div>
          <component
            :is="headingTag"
            data-slot="perfume-name"
            class="text-shop-ink text-2xl font-semibold lg:text-3xl"
            >{{ name }}</component
          >
          <p
            v-if="detail.unavailable"
            data-slot="perfume-unavailable"
            class="text-shop-destructive text-sm font-medium"
          >
            {{ t("shop.perfume.unavailable") }}
          </p>
        </div>

        <p
          v-if="notesLine"
          data-slot="perfume-notes"
          class="text-shop-muted text-sm"
        >
          {{ notesLine }}
        </p>
        <p
          data-slot="perfume-description"
          class="text-shop-ink text-sm leading-relaxed whitespace-pre-line"
        >
          {{ pick(detail.description) }}
        </p>
        <p
          data-slot="perfume-attributes"
          class="text-shop-muted text-sm font-medium"
        >
          {{ attributes }}
        </p>

        <dl
          v-if="detail.detailRows.length > 0"
          data-slot="perfume-detail-rows"
          :aria-label="t('shop.perfume.details.label')"
          class="border-shop-line grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 border-y py-3 text-sm"
        >
          <template v-for="(row, index) in detail.detailRows" :key="index">
            <dt class="text-shop-muted">{{ pick(row.label) }}</dt>
            <dd class="text-shop-ink">{{ pick(row.value) }}</dd>
          </template>
        </dl>

        <PerfumeSizePicker
          v-if="detail.sizes.length > 0"
          v-model="selectedMl"
          :sizes="detail.sizes"
          :percentage="detail.promotion?.percentage ?? null"
          :disabled="detail.unavailable"
          :name="detail.id"
        />

        <div data-slot="perfume-actions" class="flex items-center gap-3">
          <button
            v-if="detail.unavailable"
            type="button"
            disabled
            data-slot="perfume-unavailable-button"
            class="bg-shop-soft text-shop-muted rounded-shop-pill h-10.25 flex-1 cursor-not-allowed px-5 text-sm font-medium"
          >
            {{ t("shop.perfume.unavailable") }}
          </button>
          <slot v-else name="actions" :size="selectedSize">
            <ShopButton
              data-slot="perfume-add-to-cart"
              class="flex-1"
              :disabled="!selectedSize"
              @click="addToCart"
              >{{ t("shop.perfume.addToCart") }}</ShopButton
            >
          </slot>
          <button
            type="button"
            data-slot="favorite"
            :aria-pressed="favorited ? 'true' : 'false'"
            :aria-label="t('shop.perfume.favorite', { name })"
            class="border-shop-line text-shop-ink rounded-shop-pill focus-visible:ring-shop-ring ms-auto grid size-10.25 shrink-0 cursor-pointer place-items-center border outline-none focus-visible:ring-2"
            @click="toggle(detail.id)"
          >
            <IconHeart
              aria-hidden="true"
              class="size-5"
              :class="favorited ? 'fill-current' : ''"
            />
          </button>
        </div>
      </div>
    </article>

    <section
      v-if="$slots.reviews"
      data-slot="perfume-reviews"
      class="bg-shop-surface border-shop-line rounded-shop-panel border p-4 lg:p-6"
    >
      <slot name="reviews" />
    </section>
  </div>
</template>
