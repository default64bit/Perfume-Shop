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
const page = computed(() => {
  const raw = Array.isArray(route.query.page) ? route.query.page[0] : route.query.page;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 1 ? parsed : 1;
});

const params = computed(() => ({ locale: lang.value, page: page.value }));
const { query, data } = useBlogArticles(params);

onServerPrefetch(async () => {
  await query.suspense().catch(() => undefined);
});

const isEmpty = computed(() => Boolean(data.value) && (data.value?.items.length ?? 0) === 0);
const origin = computed(() => (site.url ?? "").replace(/\/+$/, ""));
const basePath = computed(() => routes.blog());
const canonicalPath = computed(() => (page.value > 1 ? `${basePath.value}?page=${page.value}` : basePath.value));
const localeNeutralPath = computed(() => (page.value > 1 ? `/blog?page=${page.value}` : "/blog"));

useSeoMeta({
  title: () => t("blog.listing.seoTitle"),
  description: () => t("blog.listing.seoDescription"),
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
  script: () => [
    {
      type: "application/ld+json",
      key: "blog-breadcrumb-jsonld",
      innerHTML: serializeJsonLd(
        buildBlogBreadcrumbJsonLd([
          { name: t("nav.home"), item: origin.value ? `${origin.value}${routes.home()}` : undefined },
          { name: t("nav.blog"), item: origin.value ? `${origin.value}${routes.blog()}` : undefined },
        ]),
      ),
    },
  ],
});
</script>

<template>
  <BlogListingView
    :eyebrow="t('blog.listing.eyebrow')"
    :heading="t('blog.listing.heading')"
    :lead="t('blog.listing.lead')"
    :base-path="basePath"
    :data="data"
    :loading="query.isPending.value"
    :error="query.isError.value"
    :page="page"
    @retry="query.refetch()"
  />
</template>
