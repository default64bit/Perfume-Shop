<script setup lang="ts">
import { IconArticle, IconChevronLeft, IconChevronRight } from "@tabler/icons-vue";
import EmptyState from "~/components/design-system/EmptyState.vue";
import ShopButton from "~/components/design-system/ShopButton.vue";
import InlineRetry from "~/components/shop/InlineRetry.vue";
import BlogArticleCard from "~/components/shop/blog/BlogArticleCard.vue";
import type { PublicBlogArticlesResponse } from "~~/shared/schemas/blog-public";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";

// Shared Variant A (Editorial Magazine) listing & category view (.specs/blog/spec.md):
// page 1 shows 1 featured lead card + up to 18 grid cards; pages 2+ show up to 18 grid cards.
const props = defineProps<{
  eyebrow: string;
  heading: string;
  lead?: string;
  /** Locale-prefixed base path for pagination links (e.g. `/blog` or `/en/blog/category/guides`). */
  basePath: string;
  activeCategorySlug?: string;
  activeCategoryName?: string;
  data: PublicBlogArticlesResponse | null;
  loading: boolean;
  error: boolean;
  page: number;
}>();

const emit = defineEmits<{ retry: [] }>();

const { t, locale } = useI18n();
const routes = useShopRoutes();
const lang = computed(() => (locale.value === "en" ? "en" : "fa"));

const items = computed(() => props.data?.items ?? []);
const categories = computed(() => props.data?.categories ?? []);
const totalPages = computed(() => props.data?.totalPages ?? 0);

const featuredItem = computed(() => (props.page === 1 && items.value.length > 0 ? items.value[0]! : null));
const gridItems = computed(() => (props.page === 1 ? items.value.slice(1) : items.value));

const pageHref = (targetPage: number) =>
  targetPage <= 1 ? props.basePath : `${props.basePath}?page=${targetPage}`;

const pageNumbers = computed<Array<number | "ellipsis">>(() => {
  const total = totalPages.value;
  if (total <= 1) return [];
  if (total <= 7) return Array.from({ length: total }, (_, idx) => idx + 1);
  const current = props.page;
  const pages = new Set<number>([1, total, current, current - 1, current + 1]);
  const sorted = [...pages].filter((n) => n >= 1 && n <= total).sort((a, b) => a - b);
  const out: Array<number | "ellipsis"> = [];
  for (let i = 0; i < sorted.length; i += 1) {
    if (i > 0 && sorted[i]! - sorted[i - 1]! > 1) out.push("ellipsis");
    out.push(sorted[i]!);
  }
  return out;
});

const digits = (n: number) => toLocaleDigits(String(n), lang.value);
</script>

<template>
  <div data-page="blog-listing" class="px-shop-page mx-auto flex w-full max-w-[calc(1312px+2*var(--spacing-shop-page))] flex-col gap-8 pt-6 pb-16">
    <!-- Breadcrumb (category pages) -->
    <nav
      v-if="activeCategoryName"
      :aria-label="t('blog.breadcrumb.label')"
      data-slot="blog-breadcrumb"
      class="text-shop-muted flex flex-wrap items-center gap-1.5 text-[13px]"
    >
      <NuxtLink :to="routes.home()" class="hover:text-shop-ink focus-visible:ring-shop-ring rounded-sm outline-none hover:underline focus-visible:ring-2">
        {{ t("nav.home") }}
      </NuxtLink>
      <IconChevronRight aria-hidden="true" class="size-3.5 rtl:rotate-180" />
      <NuxtLink :to="routes.blog()" class="hover:text-shop-ink focus-visible:ring-shop-ring rounded-sm outline-none hover:underline focus-visible:ring-2">
        {{ t("nav.blog") }}
      </NuxtLink>
      <IconChevronRight aria-hidden="true" class="size-3.5 rtl:rotate-180" />
      <span class="text-shop-ink font-medium" aria-current="page">{{ activeCategoryName }}</span>
    </nav>

    <!-- Header -->
    <header class="flex max-w-2xl flex-col gap-2">
      <p class="text-shop-muted text-xs font-semibold tracking-wider uppercase">{{ eyebrow }}</p>
      <h1 class="text-shop-ink text-3xl font-bold tracking-tight sm:text-4xl">{{ heading }}</h1>
      <p v-if="lead" class="text-shop-muted text-base leading-relaxed">{{ lead }}</p>
    </header>

    <!-- Category pill bar -->
    <nav
      v-if="categories.length > 0 || activeCategorySlug"
      :aria-label="t('blog.listing.categoriesLabel')"
      data-slot="blog-category-pills"
      class="flex gap-2 overflow-x-auto pb-1"
    >
      <NuxtLink
        :to="routes.blog()"
        :aria-current="!activeCategorySlug ? 'page' : undefined"
        class="focus-visible:ring-shop-ring rounded-shop-pill inline-flex h-9 shrink-0 items-center border px-4 text-sm font-medium transition-colors outline-none focus-visible:ring-2"
        :class="
          !activeCategorySlug
            ? 'bg-shop-inverse border-shop-inverse text-shop-inverse-ink'
            : 'bg-shop-surface border-shop-line text-shop-muted hover:bg-shop-soft hover:text-shop-ink'
        "
      >
        {{ t("blog.listing.allArticles") }}
      </NuxtLink>
      <NuxtLink
        v-for="cat in categories"
        :key="cat.id"
        :to="routes.blogCategory(cat.slug)"
        :aria-current="activeCategorySlug === cat.slug ? 'page' : undefined"
        class="focus-visible:ring-shop-ring rounded-shop-pill inline-flex h-9 shrink-0 items-center border px-4 text-sm font-medium transition-colors outline-none focus-visible:ring-2"
        :class="
          activeCategorySlug === cat.slug
            ? 'bg-shop-inverse border-shop-inverse text-shop-inverse-ink'
            : 'bg-shop-surface border-shop-line text-shop-muted hover:bg-shop-soft hover:text-shop-ink'
        "
      >
        {{ cat.name }}
      </NuxtLink>
    </nav>

    <!-- Error -->
    <InlineRetry v-if="error && !data" :message="t('blog.listing.error')" @retry="emit('retry')" />

    <!-- Loading skeleton -->
    <div v-else-if="loading && !data" data-slot="blog-loading" aria-busy="true" class="flex flex-col gap-6">
      <div class="bg-shop-soft rounded-shop-card h-72 w-full motion-safe:animate-pulse" />
      <div class="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
        <div v-for="n in 6" :key="n" class="bg-shop-soft rounded-shop-card h-80 motion-safe:animate-pulse" />
      </div>
    </div>

    <!-- Empty state -->
    <EmptyState
      v-else-if="items.length === 0"
      :title="activeCategoryName ? t('blog.category.emptyTitle') : t('blog.listing.emptyTitle')"
      :description="activeCategoryName ? t('blog.category.emptyDescription') : t('blog.listing.emptyDescription')"
    >
      <template #icon><IconArticle class="size-10" :stroke-width="1.5" /></template>
      <template #actions>
        <ShopButton v-if="activeCategoryName" variant="outline" as-child>
          <NuxtLink :to="routes.blog()">{{ t("blog.listing.allArticles") }}</NuxtLink>
        </ShopButton>
        <ShopButton as-child>
          <NuxtLink :to="routes.shop()">{{ t("blog.listing.backToShop") }}</NuxtLink>
        </ShopButton>
      </template>
    </EmptyState>

    <!-- Articles grid -->
    <section v-else class="flex flex-col gap-8" :aria-label="heading">
      <BlogArticleCard v-if="featuredItem" :article="featuredItem" featured priority />

      <div
        v-if="gridItems.length > 0"
        data-slot="blog-article-grid"
        class="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3"
      >
        <BlogArticleCard
          v-for="(article, idx) in gridItems"
          :key="article.id"
          :article="article"
          :priority="page > 1 && idx < 3"
        />
      </div>

      <!-- Crawlable numbered pagination -->
      <nav
        v-if="totalPages > 1"
        :aria-label="t('blog.pagination.label')"
        data-slot="blog-pagination"
        class="flex flex-wrap items-center justify-center gap-1.5 pt-4"
      >
        <NuxtLink
          v-if="page > 1"
          :to="pageHref(page - 1)"
          rel="prev"
          data-slot="pagination-prev"
          class="bg-shop-surface border-shop-line text-shop-ink hover:bg-shop-soft focus-visible:ring-shop-ring rounded-shop-pill inline-flex h-10 items-center gap-1 border px-4 text-sm font-medium outline-none focus-visible:ring-2"
        >
          <IconChevronLeft aria-hidden="true" class="size-4 rtl:rotate-180" />
          <span>{{ t("blog.pagination.previous") }}</span>
        </NuxtLink>
        <span
          v-else
          aria-disabled="true"
          class="bg-shop-soft border-shop-line text-shop-muted rounded-shop-pill inline-flex h-10 items-center gap-1 border px-4 text-sm font-medium opacity-60"
        >
          <IconChevronLeft aria-hidden="true" class="size-4 rtl:rotate-180" />
          <span>{{ t("blog.pagination.previous") }}</span>
        </span>

        <template v-for="(entry, idx) in pageNumbers" :key="`${entry}-${idx}`">
          <span v-if="entry === 'ellipsis'" aria-hidden="true" class="text-shop-muted px-2 text-sm">…</span>
          <NuxtLink
            v-else
            :to="pageHref(entry)"
            :aria-current="entry === page ? 'page' : undefined"
            class="focus-visible:ring-shop-ring rounded-shop-pill inline-flex size-10 items-center justify-center border text-sm font-medium tabular-nums outline-none focus-visible:ring-2"
            :class="
              entry === page
                ? 'bg-shop-inverse border-shop-inverse text-shop-inverse-ink'
                : 'bg-shop-surface border-shop-line text-shop-ink hover:bg-shop-soft'
            "
          >
            {{ digits(entry) }}
          </NuxtLink>
        </template>

        <NuxtLink
          v-if="page < totalPages"
          :to="pageHref(page + 1)"
          rel="next"
          data-slot="pagination-next"
          class="bg-shop-surface border-shop-line text-shop-ink hover:bg-shop-soft focus-visible:ring-shop-ring rounded-shop-pill inline-flex h-10 items-center gap-1 border px-4 text-sm font-medium outline-none focus-visible:ring-2"
        >
          <span>{{ t("blog.pagination.next") }}</span>
          <IconChevronRight aria-hidden="true" class="size-4 rtl:rotate-180" />
        </NuxtLink>
        <span
          v-else
          aria-disabled="true"
          class="bg-shop-soft border-shop-line text-shop-muted rounded-shop-pill inline-flex h-10 items-center gap-1 border px-4 text-sm font-medium opacity-60"
        >
          <span>{{ t("blog.pagination.next") }}</span>
          <IconChevronRight aria-hidden="true" class="size-4 rtl:rotate-180" />
        </span>
      </nav>
    </section>
  </div>
</template>
