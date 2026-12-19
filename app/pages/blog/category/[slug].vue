<script setup lang="ts">
import BlogListingView from "~/components/shop/blog/BlogListingView.vue";
import { useBlogArticles } from "~/composables/blog/useBlogArticles";
import {
  blogPathAlternates,
  buildBlogBreadcrumbJsonLd,
  serializeJsonLd,
} from "~~/shared/utils/blog-jsonld";

const route = useRoute();
const { t, locale } = useI18n();
const routes = useShopRoutes();
const site = useSiteConfig();

const lang = computed<"fa" | "en">(() => (locale.value === "en" ? "en" : "fa"));
const slug = computed(() => String(route.params.slug ?? ""));
const page = computed(() => {
  const raw = Array.isArray(route.query.page) ? route.query.page[0] : route.query.page;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : 1;
});

const params = computed(() => ({ locale: lang.value, category: slug.value, page: page.value }));
const { query, data, notFound } = useBlogArticles(params);

onServerPrefetch(async () => {
  await query.suspense().catch(() => undefined);
  if (notFound.value) throw createError({ statusCode: 404, statusMessage: "Not Found", fatal: true });
});

watch(notFound, (missing) => {
  if (missing) showError({ statusCode: 404, statusMessage: "Not Found" });
});

const activeCategory = computed(() => data.value?.activeCategory ?? null);
const categoryName = computed(() => activeCategory.value?.name ?? slug.value);
const isEmpty = computed(() => Boolean(data.value) && (data.value?.items.length ?? 0) === 0);
const origin = computed(() => (site.url ?? "").replace(/\/+$/, ""));
const basePath = computed(() => routes.blogCategory(slug.value));
const canonicalPath = computed(() => (page.value > 1 ? `${basePath.value}?page=${page.value}` : basePath.value));
const localeNeutralPath = computed(() => {
  const base = `/blog/category/${encodeURIComponent(slug.value)}`;
  return page.value > 1 ? `${base}?page=${page.value}` : base;
});

useSeoMeta({
  title: () => (activeCategory.value ? t("blog.category.seoTitle", { name: activeCategory.value.name }) : t("nav.blog")),
  description: () =>
    activeCategory.value ? t("blog.category.seoDescription", { name: activeCategory.value.name }) : t("blog.listing.seoDescription"),
  robots: () => (isEmpty.value ? "noindex, follow" : undefined),
});

useHead({
  link: () => [
    ...(origin.value ? [{ rel: "canonical" as const, href: `${origin.value}${canonicalPath.value}` }] : []),
    ...(!isEmpty.value && origin.value
      ? blogPathAlternates(localeNeutralPath.value, origin.value).map(({ hreflang, href }) => ({
          rel: "alternate" as const,
          hreflang,
          href,
        }))
      : []),
  ],
  script: () =>
    activeCategory.value
      ? [
          {
            type: "application/ld+json",
            key: "blog-breadcrumb-jsonld",
            innerHTML: serializeJsonLd(
              buildBlogBreadcrumbJsonLd([
                { name: t("nav.home"), item: origin.value ? `${origin.value}${routes.home()}` : undefined },
                { name: t("nav.blog"), item: origin.value ? `${origin.value}${routes.blog()}` : undefined },
                { name: activeCategory.value.name, item: origin.value ? `${origin.value}${basePath.value}` : undefined },
              ]),
            ),
          },
        ]
      : [],
});
</script>

<template>
  <BlogListingView
    :eyebrow="t('blog.category.eyebrow')"
    :heading="categoryName"
    :base-path="basePath"
    :active-category-slug="slug"
    :active-category-name="activeCategory?.name"
    :data="data"
    :loading="query.isPending.value"
    :error="query.isError.value"
    :page="page"
    @retry="query.refetch()"
  />
</template>
