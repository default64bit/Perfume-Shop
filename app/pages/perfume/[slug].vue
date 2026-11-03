<script setup lang="ts">
import { IconChevronRight } from "@tabler/icons-vue";
import { buildPerfumeJsonLd, perfumeAlternates } from "~~/shared/utils/perfume-jsonld";
import { isPerfumeDialogEntry } from "~/utils/perfume-dialog-entry";

// The dedicated perfume page (`/perfume/{slug}`, `/en/perfume/{slug}`): the page view (`PerfumePageView`,
// not the dialog's view) under the page's only h1, in a 1200 px column with a Shop > Brand > Perfume
// breadcrumb above it. The server fetches the
// detail under the key the product dialog will share and emits the `Product` structured data; the
// client refetches on mount. A historical slug is redirected (301) before this page renders; a draft,
// archived or unknown slug renders the storefront 404.
// Opening a perfume in the product dialog is a navigation to this route that must not scroll the page
// behind it (the shop keeps its offset); every other navigation to it scrolls as usual.
definePageMeta({ scrollToTop: () => !isPerfumeDialogEntry() });

const route = useRoute();
const router = useRouter();
const { t, locale } = useI18n();
const routes = useShopRoutes();
const site = useSiteConfig();

const slug = computed(() => String(route.params.slug ?? ""));
const { query, detail, notFound } = usePerfumeDetail(slug);
const lang = computed(() => (locale.value === "en" ? "en" : "fa"));

// The composable's own prefetch runs concurrently, so wait for the same query before deciding: a
// missing perfume must answer the real 404 status, not a 200 with an empty page.
onServerPrefetch(async () => {
  await query.suspense().catch(() => undefined);
  if (notFound.value) throw createError({ statusCode: 404, statusMessage: "Not Found", fatal: true });
});
watch(notFound, (missing) => {
  if (missing) showError({ statusCode: 404, statusMessage: "Not Found" });
});

// The API answers a historical slug with the canonical one: correct the address without a new entry.
watch(
  () => detail.value?.slug,
  (canonical) => {
    if (canonical && canonical !== slug.value) void router.replace({ path: routes.perfume(canonical), query: route.query, hash: route.hash });
  },
);

const pageName = computed(() => (detail.value ? detail.value.name[lang.value] || detail.value.name.fa : ""));
useSeoMeta({
  title: () => pageName.value,
  description: () => (detail.value ? (detail.value.description[lang.value] || detail.value.description.fa).replace(/\s+/g, " ").slice(0, 160) : undefined),
  ogImage: () => detail.value?.images[0]?.url,
  ogImageWidth: () => detail.value?.images[0]?.width,
  ogImageHeight: () => detail.value?.images[0]?.height,
});
useHead({
  link: () => (detail.value ? perfumeAlternates(detail.value.slug, site.url ?? "").map(({ hreflang, href }) => ({ rel: "alternate", hreflang, href })) : []),
  script: () =>
    detail.value
      ? [{ type: "application/ld+json", key: "perfume-jsonld", innerHTML: JSON.stringify(buildPerfumeJsonLd(detail.value, lang.value, `${site.url ?? ""}${routes.perfume(detail.value.slug)}`)) }]
      : [],
});

// "< Shop" goes Back when the previous history entry is the shop, otherwise it opens a fresh /shop.
const shopHref = computed(() => routes.shop());
function onBack(event: MouseEvent) {
  const back = (window.history.state as { back?: string | null } | null)?.back;
  if (typeof back === "string" && /^(\/en)?\/shop(?:[/?#]|$)/.test(back)) {
    event.preventDefault();
    router.back();
  }
}
</script>

<template>
  <div data-page="perfume" class="px-shop-page mx-auto flex w-full max-w-[calc(1200px+2*var(--spacing-shop-page))] flex-col gap-4 pt-3 pb-16">
    <nav :aria-label="t('shop.perfume.page.breadcrumb')" data-slot="perfume-breadcrumb" class="text-shop-muted flex flex-wrap items-center gap-1.5 text-[13px]">
      <NuxtLink
        :to="shopHref"
        data-slot="perfume-back"
        class="text-shop-ink focus-visible:ring-shop-ring rounded-sm font-medium outline-none hover:underline focus-visible:ring-2"
        @click="onBack"
      >
        {{ t("shop.perfume.page.back") }}
      </NuxtLink>
      <template v-if="detail">
        <IconChevronRight aria-hidden="true" class="size-3.5 rtl:rotate-180" />
        <span>{{ detail.brand[lang] || detail.brand.fa }}</span>
        <IconChevronRight aria-hidden="true" class="size-3.5 rtl:rotate-180" />
        <span class="text-shop-ink" aria-current="page">{{ pageName }}</span>
      </template>
    </nav>

    <PerfumePageView v-if="detail" :detail="detail">
      <template #reviews>
        <PerfumeReviews :slug="detail.slug" :rating="detail.rating">
          <template #footer><ReviewViewerState :perfume-id="detail.id" :slug="detail.slug" /></template>
        </PerfumeReviews>
      </template>
    </PerfumePageView>
    <div v-else-if="query.isError.value && !notFound" data-slot="perfume-error" class="flex min-h-52 flex-col items-center justify-center gap-4 text-sm">
      <p role="status">{{ t("shop.perfume.error") }}</p>
      <ShopButton data-slot="perfume-retry" @click="query.refetch()">{{ t("shop.perfume.retry") }}</ShopButton>
    </div>
    <PerfumeDetailSkeleton v-else />
  </div>
</template>
