<script setup lang="ts">
import { IconArrowUpRight } from "@tabler/icons-vue";
import ShopFromPrice from "~/components/shop/ShopFromPrice.vue";
import type { PerfumeCard } from "~~/shared/schemas/perfume-card";

// Style A (Horizontal Split Card) for inline Perfume recommendations inside Blog Articles (.specs/blog/spec.md):
// --shop-surface fill, 1px --shop-line border, rounded-shop-card, square thumbnail, localized brand & name,
// live price/promotion (or Unavailable badge), and inverse pill CTA linking to the canonical perfume page.
const props = defineProps<{ perfume: PerfumeCard }>();

const { t, locale } = useI18n();
const routes = useShopRoutes();
const lang = computed(() => (locale.value === "en" ? "en" : "fa"));

const name = computed(() => (lang.value === "en" ? props.perfume.name.en || props.perfume.name.fa : props.perfume.name.fa || props.perfume.name.en));
const alt = computed(() => (lang.value === "en" ? props.perfume.image.alt.en : props.perfume.image.alt.fa) || name.value);
const href = computed(() => routes.perfume(props.perfume.slug));
</script>

<template>
  <aside
    data-slot="blog-perfume-card"
    :data-unavailable="perfume.unavailable ? 'true' : undefined"
    class="bg-shop-surface border-shop-line rounded-shop-card my-7 flex flex-col gap-4 border p-4 sm:flex-row sm:items-center sm:gap-5"
  >
    <NuxtLink
      :to="href"
      tabindex="-1"
      aria-hidden="true"
      class="bg-shop-soft relative aspect-square w-24 shrink-0 overflow-hidden rounded-xl sm:w-28"
    >
      <NuxtImg
        :src="perfume.image.url"
        :alt="alt"
        :width="perfume.image.width"
        :height="perfume.image.height"
        loading="lazy"
        sizes="112px"
        class="size-full object-cover"
        :class="perfume.unavailable ? 'opacity-50' : ''"
      />
    </NuxtLink>

    <div class="flex min-w-0 flex-1 flex-col gap-1.5">
      <p data-slot="blog-perfume-name" class="text-shop-ink line-clamp-2 text-base font-semibold">
        {{ name }}
      </p>
      <div class="mt-0.5 text-sm">
        <span
          v-if="perfume.unavailable"
          data-slot="blog-perfume-unavailable"
          class="bg-shop-tint-rose text-shop-destructive rounded-shop-pill inline-flex items-center px-2.5 py-0.5 text-xs font-medium"
        >
          {{ t("shop.catalog.card.unavailable") }}
        </span>
        <ShopFromPrice
          v-else
          :unit-toman="perfume.fromPriceToman"
          :list-toman="perfume.listFromPriceToman"
          :percentage="perfume.promotionPercentage"
          class="text-shop-ink font-semibold"
        />
      </div>
    </div>

    <div class="shrink-0">
      <NuxtLink
        :to="href"
        data-slot="blog-perfume-cta"
        class="bg-shop-inverse text-shop-inverse-ink focus-visible:ring-shop-ring ring-offset-shop-surface rounded-shop-pill inline-flex h-10 items-center gap-1.5 px-4 text-sm font-medium transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
      >
        <span>{{ t("blog.article.viewPerfume") }}</span>
        <IconArrowUpRight aria-hidden="true" class="size-4 rtl:-scale-x-100" />
      </NuxtLink>
    </div>
  </aside>
</template>
