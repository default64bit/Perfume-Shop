<script setup lang="ts">
import { IconChevronRight } from "@tabler/icons-vue";
import InlineRetry from "~/components/shop/InlineRetry.vue";
import BlogBodyRenderer from "~/components/shop/blog/BlogBodyRenderer.vue";
import { useBlogArticle } from "~/composables/blog/useBlogArticle";
import { shouldShowLastUpdated } from "~~/shared/utils/blog-dates";
import {
  blogArticleAlternates,
  buildBlogBreadcrumbJsonLd,
  buildBlogPostingJsonLd,
  serializeJsonLd,
} from "~~/shared/utils/blog-jsonld";
import { formatDate } from "~~/shared/utils/format-date";

const route = useRoute();
const { t, locale } = useI18n();
const routes = useShopRoutes();
const site = useSiteConfig();
const localeSwitchOverride = useLocaleSwitchOverride();

const lang = computed<"fa" | "en">(() => (locale.value === "en" ? "en" : "fa"));
const slug = computed(() => String(route.params.slug ?? ""));
const { query, article, notFound } = useBlogArticle(slug, lang);

onServerPrefetch(async () => {
  await query.suspense().catch(() => undefined);
  if (notFound.value) throw createError({ statusCode: 404, statusMessage: "Not Found", fatal: true });
});

watch(notFound, (missing) => {
  if (missing) showError({ statusCode: 404, statusMessage: "Not Found" });
});

// When the sibling locale is not published, the footer LanguageSwitch falls back to that locale's Blog index
// instead of linking to a 404 article page (.specs/storefront-shell/spec.md, .specs/blog/spec.md).
watchEffect(() => {
  const current = article.value;
  if (!current || current.siblingPublished) {
    localeSwitchOverride.value = null;
    return;
  }
  const sibling: "fa" | "en" = lang.value === "en" ? "fa" : "en";
  localeSwitchOverride.value = { [sibling]: sibling === "en" ? "/en/blog" : "/blog" };
});
onBeforeUnmount(() => {
  localeSwitchOverride.value = null;
});

const origin = computed(() => (site.url ?? "").replace(/\/+$/, ""));
const canonicalUrl = computed(() =>
  article.value && origin.value ? `${origin.value}${routes.blogArticle(article.value.slug)}` : "",
);

const showUpdated = computed(() =>
  article.value ? shouldShowLastUpdated(article.value.publishedAt, article.value.contentUpdatedAt) : false,
);
const publishedText = computed(() => (article.value ? formatDate(article.value.publishedAt, lang.value) : ""));
const updatedText = computed(() => (article.value ? formatDate(article.value.contentUpdatedAt, lang.value) : ""));

useSeoMeta({
  title: () => (article.value ? article.value.seoTitle?.trim() || article.value.title : t("nav.blog")),
  description: () =>
    article.value ? article.value.metaDescription?.trim() || article.value.shortDescription : undefined,
  ogTitle: () => (article.value ? article.value.seoTitle?.trim() || article.value.title : undefined),
  ogDescription: () =>
    article.value ? article.value.metaDescription?.trim() || article.value.shortDescription : undefined,
  ogType: "article",
  ogImage: () => article.value?.cover.url,
  ogImageWidth: () => article.value?.cover.width,
  ogImageHeight: () => article.value?.cover.height,
  ogImageAlt: () => article.value?.cover.alt,
});

useHead({
  link: () => {
    const current = article.value;
    if (!current || !origin.value) return [];
    return [
      { rel: "canonical" as const, href: canonicalUrl.value },
      ...blogArticleAlternates(current.slug, origin.value, current.siblingPublished).map(({ hreflang, href }) => ({
        rel: "alternate" as const,
        hreflang,
        href,
      })),
    ];
  },
  script: () => {
    const current = article.value;
    if (!current) return [];
    const base = origin.value;
    const posting = buildBlogPostingJsonLd({
      title: current.title,
      shortDescription: current.shortDescription,
      seoTitle: current.seoTitle,
      metaDescription: current.metaDescription,
      categoryName: current.category.name,
      cover: current.cover,
      publishedAt: current.publishedAt,
      contentUpdatedAt: current.contentUpdatedAt,
      locale: lang.value,
      url: canonicalUrl.value || routes.blogArticle(current.slug),
      origin: base || "https://peyda.shop",
    });
    const breadcrumb = buildBlogBreadcrumbJsonLd([
      { name: t("nav.home"), item: base ? `${base}${routes.home()}` : undefined },
      { name: t("nav.blog"), item: base ? `${base}${routes.blog()}` : undefined },
      { name: current.category.name, item: base ? `${base}${routes.blogCategory(current.category.slug)}` : undefined },
      { name: current.title, item: canonicalUrl.value || undefined },
    ]);
    return [
      { type: "application/ld+json", key: "blog-posting-jsonld", innerHTML: serializeJsonLd(posting) },
      { type: "application/ld+json", key: "blog-breadcrumb-jsonld", innerHTML: serializeJsonLd(breadcrumb) },
    ];
  },
});
</script>

<template>
  <div data-page="blog-article" class="px-shop-page mx-auto w-full max-w-[calc(1040px+2*var(--spacing-shop-page))] pt-6 pb-20">
    <InlineRetry v-if="query.isError.value && !notFound && !article" :message="t('blog.article.error')" @retry="query.refetch()" />

    <div v-else-if="!article" data-slot="blog-article-loading" aria-busy="true" class="mx-auto flex max-w-3xl flex-col gap-6">
      <div class="bg-shop-soft h-4 w-48 rounded motion-safe:animate-pulse" />
      <div class="bg-shop-soft mx-auto h-10 w-3/4 rounded motion-safe:animate-pulse" />
      <div class="bg-shop-soft aspect-video w-full rounded-shop-card motion-safe:animate-pulse" />
      <div class="mx-auto flex w-full max-w-[680px] flex-col gap-3">
        <div v-for="n in 4" :key="n" class="bg-shop-soft h-4 w-full rounded motion-safe:animate-pulse" />
      </div>
    </div>

    <article v-else class="flex flex-col gap-8">
      <!-- Breadcrumb -->
      <nav
        :aria-label="t('blog.breadcrumb.label')"
        data-slot="blog-breadcrumb"
        class="text-shop-muted flex flex-wrap items-center justify-center gap-1.5 text-[13px]"
      >
        <NuxtLink :to="routes.home()" class="hover:text-shop-ink focus-visible:ring-shop-ring rounded-sm outline-none hover:underline focus-visible:ring-2">
          {{ t("nav.home") }}
        </NuxtLink>
        <IconChevronRight aria-hidden="true" class="size-3.5 rtl:rotate-180" />
        <NuxtLink :to="routes.blog()" class="hover:text-shop-ink focus-visible:ring-shop-ring rounded-sm outline-none hover:underline focus-visible:ring-2">
          {{ t("nav.blog") }}
        </NuxtLink>
        <IconChevronRight aria-hidden="true" class="size-3.5 rtl:rotate-180" />
        <NuxtLink
          :to="routes.blogCategory(article.category.slug)"
          class="hover:text-shop-ink focus-visible:ring-shop-ring rounded-sm outline-none hover:underline focus-visible:ring-2"
        >
          {{ article.category.name }}
        </NuxtLink>
        <IconChevronRight aria-hidden="true" class="size-3.5 rtl:rotate-180" />
        <span class="text-shop-ink max-w-xs truncate font-medium" aria-current="page">{{ article.title }}</span>
      </nav>

      <!-- Centered editorial header -->
      <header class="mx-auto flex max-w-3xl flex-col items-center gap-4 text-center">
        <NuxtLink
          :to="routes.blogCategory(article.category.slug)"
          data-slot="article-category-pill"
          class="bg-shop-soft text-shop-ink hover:bg-shop-line/60 focus-visible:ring-shop-ring rounded-shop-pill inline-flex items-center px-3.5 py-1 text-xs font-medium transition-colors outline-none focus-visible:ring-2"
        >
          {{ article.category.name }}
        </NuxtLink>

        <h1 class="text-shop-ink text-3xl leading-tight font-bold tracking-tight text-balance sm:text-4xl lg:text-[42px]">
          {{ article.title }}
        </h1>

        <p class="text-shop-muted max-w-2xl text-base leading-relaxed sm:text-lg">
          {{ article.shortDescription }}
        </p>

        <div data-slot="article-dates" class="text-shop-muted flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-sm">
          <span>
            {{ t("blog.article.published") }}
            <time :datetime="article.publishedAt" class="text-shop-ink font-medium">{{ publishedText }}</time>
          </span>
          <span v-if="showUpdated" data-slot="article-updated">
            {{ t("blog.article.updated") }}
            <time :datetime="article.contentUpdatedAt" class="text-shop-ink font-medium">{{ updatedText }}</time>
          </span>
        </div>
      </header>

      <!-- Wide 16:9 cover image (LCP candidate: eager + fetchpriority="high") -->
      <div class="bg-shop-soft rounded-shop-card aspect-video w-full overflow-hidden">
        <NuxtImg
          :src="article.cover.url"
          :alt="article.cover.alt"
          :width="article.cover.width"
          :height="article.cover.height"
          loading="eager"
          fetchpriority="high"
          sizes="sm:100vw lg:1040px"
          class="size-full object-cover"
        />
      </div>

      <!-- 680 px reading column -->
      <div class="mx-auto w-full max-w-[680px]">
        <BlogBodyRenderer
          :body="article.body"
          :media="article.media"
          :perfumes="article.perfumes"
          :locale="lang"
        />
      </div>
    </article>
  </div>
</template>
