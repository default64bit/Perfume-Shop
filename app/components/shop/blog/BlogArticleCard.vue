<script setup lang="ts">
import type { PublicBlogArticleSummary } from "~~/shared/schemas/blog-public";
import { formatDate } from "~~/shared/utils/format-date";

// Variant A (Editorial Magazine) article card (.specs/blog/spec.md): `featured` renders the page-1
// full-width two-column split lead card (16:10 cover beside category, date, H2 and lead); the default
// compact card renders in the 3-column desktop / 2-column tablet / 1-column phone grid with H3.
const props = defineProps<{
  article: PublicBlogArticleSummary;
  featured?: boolean;
  priority?: boolean;
}>();

const { locale } = useI18n();
const routes = useShopRoutes();
const lang = computed(() => (locale.value === "en" ? "en" : "fa"));

const href = computed(() => routes.blogArticle(props.article.slug));
const publishedText = computed(() => formatDate(props.article.publishedAt, lang.value));
</script>

<template>
  <article
    :data-slot="featured ? 'blog-featured-card' : 'blog-article-card'"
    class="group bg-shop-surface border-shop-line rounded-shop-card relative overflow-hidden border transition-colors hover:border-shop-ink/30"
    :class="featured ? 'grid lg:grid-cols-[1.15fr_1fr]' : 'flex h-full flex-col'"
  >
    <div
      class="bg-shop-soft relative aspect-[16/10] overflow-hidden"
      :class="featured ? 'lg:h-full lg:aspect-auto' : ''"
    >
      <NuxtImg
        :src="article.cover.url"
        :alt="article.cover.alt"
        :width="article.cover.width"
        :height="article.cover.height"
        :loading="priority ? 'eager' : 'lazy'"
        :fetchpriority="priority ? 'high' : undefined"
        :sizes="featured ? 'sm:100vw lg:680px' : 'sm:100vw md:50vw lg:416px'"
        class="size-full object-cover transition-transform duration-300 motion-safe:group-hover:scale-[1.03]"
      />
    </div>

    <div class="flex flex-1 flex-col gap-3" :class="featured ? 'justify-center p-6 sm:p-8 lg:p-10' : 'p-5'">
      <div class="flex flex-wrap items-center gap-2 text-xs">
        <span
          data-slot="blog-card-category"
          class="bg-shop-soft text-shop-muted rounded-shop-pill inline-flex items-center px-2.5 py-0.5 font-medium"
        >
          {{ article.category.name }}
        </span>
        <time :datetime="article.publishedAt" class="text-shop-muted">
          {{ publishedText }}
        </time>
      </div>

      <component
        :is="featured ? 'h2' : 'h3'"
        class="text-shop-ink font-semibold tracking-tight"
        :class="featured ? 'text-2xl leading-snug sm:text-3xl' : 'line-clamp-2 text-lg leading-snug'"
      >
        <NuxtLink
          :to="href"
          class="focus-visible:ring-shop-ring rounded-sm outline-none after:absolute after:inset-0 after:content-[''] focus-visible:ring-2"
        >
          {{ article.title }}
        </NuxtLink>
      </component>

      <p
        class="text-shop-muted leading-relaxed"
        :class="featured ? 'line-clamp-3 text-base' : 'line-clamp-3 text-sm'"
      >
        {{ article.shortDescription }}
      </p>
    </div>
  </article>
</template>
