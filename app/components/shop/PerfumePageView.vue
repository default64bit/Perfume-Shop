<script setup lang="ts">
import {
  IconCalendarEvent,
  IconFlask,
  IconGenderBigender,
  IconHeart,
  IconMinus,
  IconPlus,
  IconTemperature,
} from "@tabler/icons-vue";
import type { PerfumeDetail } from "~~/shared/schemas/perfume-detail";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { formatToman } from "~~/shared/utils/mega-menu";
import { useCartMotionStore } from "~/stores/cart-motion";
import { useCartStore } from "~/stores/cart";

// The dedicated page's perfume view (shop-page spec "Dedicated perfume page"): the photo carousel
// beside the buy column (brand, name, rating, price with its promotion tag, description, bottle
// sizes, quantity with Add to cart, the perfume's categories), then the detail rows table and the
// Reviews card. The product dialog keeps `PerfumeDetailView`; both read the same `PerfumeDetail`.
const props = defineProps<{ detail: PerfumeDetail }>();
defineSlots<{ reviews?: () => unknown }>();

const MAX_QUANTITY = 5;
const { t, locale } = useI18n();
const lang = computed(() => (locale.value === "en" ? "en" : "fa"));
const pick = (value: { fa: string; en: string }) =>
  value[lang.value] || value[lang.value === "en" ? "fa" : "en"];
const num = (value: number) => toLocaleDigits(String(value), lang.value);
const price = (value: number) =>
  t("shop.price.amount", { price: formatToman(value, lang.value) });
const list = (values: string[]) =>
  new Intl.ListFormat(lang.value, { type: "unit", style: "short" }).format(
    values,
  );

const name = computed(() => pick(props.detail.name));
const notes = computed(() =>
  list(props.detail.notes.map((note) => pick(note.name))),
);
const occasions = computed(() =>
  list(props.detail.occasions.map((occasion) => pick(occasion.name))),
);
const gender = computed(() =>
  t(
    `shop.catalog.filters.category.${props.detail.gender === "both" ? "unisex" : props.detail.gender}`,
  ),
);
const temperature = computed(() =>
  t(`shop.catalog.filters.temperature.${props.detail.temperature}`),
);

const hasRating = computed(
  () => props.detail.rating.count > 0 && props.detail.rating.average !== null,
);
const averageText = computed(() =>
  hasRating.value
    ? num(Math.round(props.detail.rating.average! * 10) / 10).replace(
        ".",
        lang.value === "fa" ? "٫" : ".",
      )
    : "",
);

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
const promoted = computed(
  () =>
    props.detail.promotion !== null &&
    selectedSize.value !== null &&
    selectedSize.value.listPriceToman !== selectedSize.value.priceToman,
);

// Add to cart: the quantity is how many bottles one press adds (the cart keeps one line per size, at most
// five). The store applies the rules and toasts a rejected add; each accepted bottle flies to the cart.
const quantity = ref(1);
const cart = useCartStore();
const motion = useCartMotionStore();
const gallery = ref<{ $el: Element } | null>(null);
function addToCart() {
  const size = selectedSize.value;
  if (!size) return;
  for (let bottle = 0; bottle < quantity.value; bottle++) {
    const outcome = cart.add(props.detail, size.ml);
    if (outcome !== "added" && outcome !== "incremented") break;
    if (gallery.value?.$el && props.detail.images[0])
      motion.play({
        from: gallery.value.$el,
        imageUrl: props.detail.images[0].url,
      });
  }
  quantity.value = 1;
}

// Favorite: the heart pops and a ring of small hearts bursts when it turns on; it only settles back when it turns off.
const { isFavorite, toggle } = useFavorites(computed(() => [props.detail.id]));
const favorited = computed(() => isFavorite(props.detail.id));
const heart = ref<HTMLElement | null>(null);
const sparks = ref<HTMLElement[]>([]);
const SPARKS = 8;
function animateHeart(turningOn: boolean) {
  if (
    typeof matchMedia === "function" &&
    matchMedia("(prefers-reduced-motion: reduce)").matches
  )
    return;
  if (typeof Element.prototype.animate !== "function") return;
  heart.value?.animate(
    turningOn
      ? [
          { transform: "scale(1)" },
          { transform: "scale(0.7)", offset: 0.2 },
          { transform: "scale(1.4)", offset: 0.55 },
          { transform: "scale(1)" },
        ]
      : [
          { transform: "scale(1)" },
          { transform: "scale(0.85)", offset: 0.4 },
          { transform: "scale(1)" },
        ],
    { duration: turningOn ? 520 : 260, easing: "ease-out" },
  );
  if (!turningOn) return;
  sparks.value.forEach((spark, index) => {
    const angle = (index / SPARKS) * Math.PI * 2;
    spark.animate(
      [
        { transform: "translate(0, 0) scale(1)", opacity: 1 },
        {
          transform: `translate(${Math.cos(angle) * 26}px, ${Math.sin(angle) * 26}px) scale(0.2)`,
          opacity: 0,
        },
      ],
      { duration: 560, easing: "ease-out" },
    );
  });
}
const session = useAuthSession();
function onFavorite() {
  // A guest's tap opens the sign-in dialog instead of changing the heart, so it plays no motion.
  if (session.isSignedIn.value) animateHeart(!favorited.value);
  toggle(props.detail.id);
}

const facts = computed(() =>
  [
    {
      slot: "gender",
      label: t("shop.catalog.filters.category.title"),
      value: gender.value,
      icon: IconGenderBigender,
      tint: "bg-shop-tint-lavender",
    },
    {
      slot: "temperature",
      label: t("shop.catalog.filters.temperature.title"),
      value: temperature.value,
      icon: IconTemperature,
      tint: "bg-shop-tint-rose",
    },
    {
      slot: "occasions",
      label: t("shop.catalog.filters.occasion"),
      value: occasions.value,
      icon: IconCalendarEvent,
      tint: "bg-shop-tint-sage",
    },
    {
      slot: "notes",
      label: t("shop.catalog.filters.notes"),
      value: notes.value,
      icon: IconFlask,
      tint: "bg-shop-soft",
    },
  ].filter((fact) => fact.value),
);
</script>

<template>
  <div data-slot="perfume-detail" class="flex flex-col gap-6 lg:gap-8">
    <article
      class="grid gap-6 lg:grid-cols-[1.05fr_1fr] lg:items-start lg:gap-14"
    >
      <PerfumePageGallery
        ref="gallery"
        :images="detail.images"
        :name="name"
        class="lg:sticky lg:top-28"
      >
        <template #overlay>
          <button
            type="button"
            data-slot="favorite"
            :aria-pressed="favorited ? 'true' : 'false'"
            :aria-label="t('shop.perfume.favorite', { name })"
            class="bg-shop-surface text-shop-ink rounded-shop-pill focus-visible:ring-shop-ring shadow-shop-sm absolute end-4 top-4 grid size-11 cursor-pointer place-items-center outline-none focus-visible:ring-2"
            @click="onFavorite"
          >
            <span ref="heart" class="relative grid place-items-center">
              <IconHeart
                aria-hidden="true"
                class="size-5 transition-colors motion-reduce:transition-none"
                :class="favorited ? 'text-shop-destructive fill-current' : ''"
              />
              <span
                v-for="n in SPARKS"
                :key="n"
                :ref="
                  (el) => {
                    if (el) sparks[n - 1] = el as HTMLElement;
                  }
                "
                aria-hidden="true"
                data-slot="favorite-spark"
                class="bg-shop-destructive pointer-events-none absolute start-1/2 top-1/2 -ms-0.75 -mt-0.75 size-1.5 rounded-full opacity-0"
              />
            </span>
          </button>
        </template>
      </PerfumePageGallery>

      <div class="flex min-w-0 flex-col gap-5">
        <div class="flex flex-col gap-2">
          <p
            data-slot="perfume-brand"
            class="text-shop-muted text-[13px] font-medium"
          >
            {{ pick(detail.brand) }}
          </p>
          <h1
            data-slot="perfume-name"
            class="text-shop-ink text-3xl leading-tight font-semibold lg:text-5xl"
          >
            {{ name }}
          </h1>
          <p
            v-if="detail.unavailable"
            data-slot="perfume-unavailable"
            class="text-shop-destructive text-sm font-medium"
          >
            {{ t("shop.perfume.unavailable") }}
          </p>
          <div data-slot="perfume-rating" class="flex items-center gap-2">
            <RankingStars
              :value="hasRating ? detail.rating.average! : 0"
              :label="
                hasRating
                  ? t('shop.perfume.reviews.stars', { rating: averageText })
                  : t('shop.perfume.reviews.noRating')
              "
            />
            <template v-if="hasRating">
              <span class="text-shop-ink text-sm font-semibold">{{
                averageText
              }}</span>
              <a
                href="#reviews"
                class="text-shop-muted rounded-sm text-sm underline-offset-4 hover:underline"
                >({{
                  t("shop.perfume.reviews.verified", {
                    count: num(detail.rating.count),
                  })
                }})</a
              >
            </template>
            <span v-else class="text-shop-muted text-sm">{{
              t("shop.perfume.reviews.noRating")
            }}</span>
          </div>
        </div>

        <p
          data-slot="perfume-description"
          class="text-shop-ink max-w-prose text-[15px] leading-relaxed whitespace-pre-line"
        >
          {{ pick(detail.description) }}
        </p>

        <fieldset
          v-if="detail.sizes.length > 0"
          data-slot="perfume-sizes"
          class="m-0 flex min-w-0 flex-col gap-2 border-0 p-0"
          :disabled="detail.unavailable"
        >
          <legend class="text-shop-ink mb-2 p-0 text-sm font-semibold">
            {{ t("shop.perfume.sizes.label") }}
          </legend>
          <div class="flex flex-wrap gap-2">
            <label
              v-for="size in detail.sizes"
              :key="size.ml"
              data-slot="perfume-size"
              class="bg-shop-soft text-shop-ink has-checked:bg-shop-inverse has-checked:text-shop-inverse-ink has-focus-visible:ring-shop-ring rounded-shop-pill cursor-pointer px-5 py-2 text-sm font-medium has-focus-visible:ring-2"
              :class="detail.unavailable ? 'cursor-not-allowed opacity-50' : ''"
            >
              <input
                v-model="selectedMl"
                type="radio"
                :name="`size-${detail.id}`"
                :value="size.ml"
                :disabled="detail.unavailable"
                :aria-label="
                  t('shop.perfume.sizes.optionLabel', {
                    ml: formatToman(size.ml, lang),
                    price: formatToman(size.priceToman, lang),
                  })
                "
                class="sr-only"
              />
              {{
                t("shop.perfume.sizes.option", {
                  ml: formatToman(size.ml, lang),
                })
              }}
            </label>
          </div>
        </fieldset>

        <!-- Below the sizes, where the eye already is when a size is picked, so the price change is seen.
             The small unit line is always shown (also at × 1) so a quantity change never shifts the stepper. -->
        <div
          v-if="selectedSize && !detail.unavailable"
          data-slot="perfume-price"
          class="flex flex-col gap-1"
        >
          <p
            data-slot="perfume-unit-price"
            class="text-shop-muted text-sm font-medium tabular-nums"
          >
            {{
              t("shop.perfume.page.unitTimes", {
                price: price(selectedSize.priceToman),
                count: num(quantity),
              })
            }}
          </p>
          <div class="flex items-center gap-4">
            <span
              data-slot="perfume-total"
              class="text-shop-ink text-3xl font-semibold tabular-nums lg:text-4xl"
              >{{ price(selectedSize.priceToman * quantity) }}</span
            >
            <div v-if="promoted" class="mb-2.5 flex flex-col items-start">
              <bdi
                dir="ltr"
                data-slot="promotion-pill"
                class="bg-shop-tint-rose text-shop-destructive rounded-shop-pill inline-block rotate-12 px-2.5 py-1 leading-4 font-extrabold"
                >-{{ num(detail.promotion!.percentage) }}%</bdi
              >
              <span
                data-slot="list-price"
                class="text-shop-muted text-base line-through tabular-nums"
                >{{ price(selectedSize.listPriceToman * quantity) }}</span
              >
            </div>
          </div>
        </div>

        <div
          data-slot="perfume-actions"
          class="flex items-center gap-3 md:my-6"
        >
          <button
            v-if="detail.unavailable"
            type="button"
            disabled
            data-slot="perfume-unavailable-button"
            class="bg-shop-soft text-shop-muted rounded-shop-pill h-12 flex-1 cursor-not-allowed px-5 text-sm font-medium"
          >
            {{ t("shop.perfume.unavailable") }}
          </button>
          <template v-else>
            <div
              role="group"
              data-slot="perfume-quantity"
              :aria-label="t('shop.perfume.page.quantity')"
              class="bg-shop-soft rounded-shop-pill flex shrink-0 items-center gap-1 p-1"
            >
              <button
                type="button"
                :disabled="quantity <= 1"
                :aria-label="t('cart.dropdown.decrease', { name })"
                class="bg-shop-surface text-shop-ink rounded-shop-pill focus-visible:ring-shop-ring grid size-10 cursor-pointer place-items-center outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-40"
                @click="quantity--"
              >
                <IconMinus aria-hidden="true" class="size-4" />
              </button>
              <span
                role="status"
                :aria-label="
                  t('cart.dropdown.quantity', { count: num(quantity) })
                "
                class="min-w-8 text-center text-sm font-semibold tabular-nums"
                >{{ num(quantity) }}</span
              >
              <button
                type="button"
                :disabled="quantity >= MAX_QUANTITY"
                :aria-label="t('cart.dropdown.increase', { name })"
                class="bg-shop-surface text-shop-ink rounded-shop-pill focus-visible:ring-shop-ring grid size-10 cursor-pointer place-items-center outline-none focus-visible:ring-2 disabled:cursor-not-allowed disabled:opacity-40"
                @click="quantity++"
              >
                <IconPlus aria-hidden="true" class="size-4" />
              </button>
            </div>
            <ShopButton
              data-slot="perfume-add-to-cart"
              class="h-12 flex-1 text-base"
              :disabled="!selectedSize"
              @click="addToCart"
              >{{ t("shop.perfume.addToCart") }}</ShopButton
            >
          </template>
        </div>

        <ul
          v-if="facts.length > 0"
          data-slot="perfume-facts"
          class="flex flex-wrap gap-x-6 gap-y-3 text-sm"
        >
          <li
            v-for="fact in facts"
            :key="fact.slot"
            :data-slot="`perfume-${fact.slot}`"
            class="flex items-center gap-2.5"
          >
            <span
              :class="fact.tint"
              class="grid size-9 shrink-0 place-items-center rounded-full"
              ><component :is="fact.icon" aria-hidden="true" class="size-5"
            /></span>
            <span
              ><span class="sr-only">{{ fact.label }}: </span
              >{{ fact.value }}</span
            >
          </li>
        </ul>
      </div>
    </article>

    <section
      v-if="detail.detailRows.length > 0"
      data-slot="perfume-detail-rows"
      :aria-label="t('shop.perfume.details.label')"
      class="bg-shop-surface border-shop-line rounded-shop-panel border p-5 lg:p-8"
    >
      <h2 class="text-shop-ink mb-4 text-lg font-semibold">
        {{ t("shop.perfume.details.label") }}
      </h2>
      <dl class="border-shop-line overflow-hidden rounded-xl border text-sm">
        <div
          v-for="(row, index) in detail.detailRows"
          :key="index"
          class="flex justify-between gap-6 px-4 py-3"
          :class="index % 2 === 0 ? 'bg-shop-soft' : ''"
        >
          <dt class="text-shop-muted">{{ pick(row.label) }}</dt>
          <dd class="text-shop-ink text-end">{{ pick(row.value) }}</dd>
        </div>
      </dl>
    </section>

    <section
      v-if="$slots.reviews"
      id="reviews"
      data-slot="perfume-reviews"
      class="bg-shop-surface border-shop-line rounded-shop-panel scroll-mt-28 border p-5 lg:p-8"
    >
      <slot name="reviews" />
    </section>
  </div>
</template>
