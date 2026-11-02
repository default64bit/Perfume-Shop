<script setup lang="ts">
// One favorite (Figma `Favorite row` 120:5524; profile spec "Favorite perfumes"): a 64 x 72 photo,
// the localized name and "From <price> Toman", and Remove. The photo and name are one link to the
// dedicated perfume page (a stretched link over the photo-and-text block, so there is one link with
// the name as its accessible name; Remove stays outside it). A published perfume marked unavailable
// stays linked and shows the red "Unavailable" label instead of a price. A perfume no longer shown in
// the public catalog is dimmed, shows "No longer listed" in place of the price, is not a link and
// keeps Remove. Dimming is the photo's opacity and the muted text colour (never an opacity over text,
// which would fall below the contrast minimum).
import type { FavoriteItem } from "~~/shared/schemas/favorites";
import ShopFromPrice from "~/components/shop/ShopFromPrice.vue";

const props = defineProps<{ item: FavoriteItem }>();
const emit = defineEmits<{ remove: [] }>();

const { t, locale } = useI18n();
const routes = useShopRoutes();
const lang = computed(() => (locale.value === "en" ? "en" : "fa"));
const nameOf = (name: { fa: string; en: string }) => (lang.value === "en" ? name.en || name.fa : name.fa || name.en);

const name = computed(() => nameOf(props.item.name));
const archived = computed(() => props.item.state === "archived");
const href = computed(() => (!archived.value && props.item.slug ? routes.perfume(props.item.slug) : null));
const alt = computed(() => (props.item.image ? (lang.value === "en" ? props.item.image.alt.en : props.item.image.alt.fa) || name.value : ""));
</script>

<template>
  <li
    data-slot="favorite-row"
    :data-state="item.state"
    :data-perfume-id="item.perfumeId"
    class="bg-shop-surface border-shop-line rounded-shop-card flex items-center justify-between gap-3 border px-3 py-3"
  >
    <div class="relative flex min-w-0 flex-1 items-center gap-3">
      <div class="bg-shop-soft h-[72px] w-16 shrink-0 overflow-hidden rounded-xl" :class="archived ? 'opacity-50' : ''" data-slot="favorite-photo-frame">
        <NuxtImg v-if="item.image" :src="item.image.url" alt="" :width="64" :height="72" loading="lazy" sizes="64px" class="size-full object-cover" data-slot="favorite-photo" :data-alt="alt" />
      </div>
      <div class="flex min-w-0 flex-col gap-1">
        <h2 class="min-w-0 text-base leading-snug font-medium" :class="archived ? 'text-shop-muted' : 'text-shop-ink'">
          <a
            v-if="href"
            :href="href"
            data-slot="favorite-link"
            class="focus-visible:ring-shop-ring rounded-sm outline-none after:absolute after:inset-0 after:content-[''] focus-visible:ring-2"
          >
            {{ name }}
          </a>
          <span v-else data-slot="favorite-name">{{ name }}</span>
        </h2>
        <p data-slot="favorite-price" class="text-shop-muted flex flex-wrap items-center gap-x-2 text-[13px] leading-snug">
          <template v-if="archived">
            <span data-slot="favorite-archived">{{ t("profile.favorites.noLongerListed") }}</span>
          </template>
          <template v-else-if="item.state === 'unavailable'">
            <span data-slot="favorite-unavailable" class="text-shop-destructive font-medium">{{ t("shop.catalog.card.unavailable") }}</span>
          </template>
          <ShopFromPrice v-else-if="item.fromPriceToman != null" :unit-toman="item.fromPriceToman" :list-toman="item.listFromPriceToman ?? item.fromPriceToman" :percentage="item.promotionPercentage" />
        </p>
      </div>
    </div>
    <button
      type="button"
      data-slot="favorite-remove"
      :aria-label="t('profile.favorites.removeLabel', { name })"
      class="text-shop-ink focus-visible:ring-shop-ring ring-offset-shop-bg rounded-shop-pill inline-flex h-9 shrink-0 items-center px-3 text-sm font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-offset-2"
      @click="emit('remove')"
    >
      {{ t("profile.favorites.remove") }}
    </button>
  </li>
</template>
