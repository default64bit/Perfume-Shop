<script setup lang="ts">
// The public About page (about-page spec): a shared-cached SEO page, identical bytes for every visitor. The
// read is awaited during server rendering so the content arrives with the first HTML and a never-saved About
// answers the real 404. Motion is armed on the client only and never under reduced motion (useRevealOnView).
import { IconArrowUpRight } from "@tabler/icons-vue";
import EmptyState from "~/components/design-system/EmptyState.vue";
import { aboutAlternates, aboutDescription, absoluteUrl } from "~~/shared/utils/about-page";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";

const { t, locale } = useI18n();
const routes = useShopRoutes();
const site = useSiteConfig();
const { about, unpublished, isError, isPending, settled, retry } = useAbout();
const lang = computed(() => (locale.value === "en" ? "en" : "fa"));

// The composable's own prefetch runs concurrently, so wait for the same query before answering: a never-saved
// About must be a real 404 status. Registered on the client too (it never runs there) to keep ids aligned.
const event = import.meta.server ? useRequestEvent() : undefined;
onServerPrefetch(async () => {
  await settled();
  if (unpublished.value && event) setResponseStatus(event, 404);
});

const title = computed(() => `${t("about.page.title")} | ${t("nuxtSiteConfig.name")}`);
useSeoMeta({
  titleTemplate: "%s",
  title,
  description: () => (about.value ? aboutDescription(about.value.excerpt) : undefined),
  ogTitle: title,
  ogDescription: () => (about.value ? aboutDescription(about.value.excerpt) : undefined),
  ogImage: () => (about.value?.hero ? absoluteUrl(about.value.hero.url, site.url ?? "") : undefined),
  ogImageWidth: () => about.value?.hero?.width,
  ogImageHeight: () => about.value?.hero?.height,
  robots: () => (unpublished.value ? "noindex" : undefined),
});
useHead({ link: () => aboutAlternates(site.url ?? "").map(({ hreflang, href }) => ({ rel: "alternate", hreflang, href })) });

// Motion: the header block and the arch share one reveal; the highlights and the body each reveal on first view.
const header = ref<HTMLElement | null>(null);
const list = ref<HTMLElement | null>(null);
const body = ref<HTMLElement | null>(null);
const headerReveal = useRevealOnView(header);
const listReveal = useRevealOnView(list);
const bodyReveal = useRevealOnView(body);
const hidden = (state: { armed: Ref<boolean>; revealed: Ref<boolean> }) => state.armed.value && !state.revealed.value;

const columns = computed(() => ({ 1: "lg:grid-cols-1", 2: "lg:grid-cols-2", 3: "lg:grid-cols-3" })[about.value?.highlights.length ?? 1] ?? "lg:grid-cols-3");
const index = (position: number) => toLocaleDigits(String(position + 1).padStart(2, "0"), lang.value);

// The body is the sanitized stored HTML, rendered as-is; only its look is set here.
const bodyClass = [
  "text-shop-ink max-w-2xl text-lg leading-8",
  "[&_p]:mt-5 [&>p:first-child]:mt-0 [&>p:first-child]:text-2xl [&>p:first-child]:leading-10",
  "[&_h2]:mt-12 [&_h2]:mb-3 [&_h2]:text-3xl [&_h2]:leading-tight [&_h2]:font-semibold",
  "[&_h3]:mt-9 [&_h3]:mb-2 [&_h3]:text-xl [&_h3]:leading-snug [&_h3]:font-semibold",
  "[&_ul]:mt-5 [&_ul]:list-disc [&_ul]:ps-6 [&_ol]:mt-5 [&_ol]:list-decimal [&_ol]:ps-6 [&_li]:mt-2",
  "[&_a]:underline [&_a]:underline-offset-4 [&_a:hover]:opacity-80",
];
</script>

<template>
  <div data-page="about" class="px-shop-page mx-auto max-w-[calc(1312px+2*var(--spacing-shop-page))] py-12 lg:py-20">
    <div v-if="unpublished" data-slot="about-unavailable" class="py-16">
      <EmptyState :title="t('about.unavailable.title')" :description="t('about.unavailable.description')">
        <template #actions>
          <NuxtLink
            :to="routes.home()"
            class="rounded-shop-pill bg-shop-surface text-shop-ink border-shop-line hover:bg-shop-soft focus-visible:ring-shop-ring ring-offset-shop-bg inline-flex h-10.25 items-center justify-center border px-5 text-sm font-medium whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
          >
            {{ t("error.backHome") }}
          </NuxtLink>
        </template>
      </EmptyState>
    </div>

    <InlineRetry v-else-if="isError" data-slot="about-error" :message="t('about.error.message')" @retry="retry()" />

    <div v-else-if="about" class="flex flex-col gap-12 lg:gap-20">
      <header class="grid items-start gap-10 lg:grid-cols-2 lg:gap-16">
        <div
          ref="header"
          data-slot="about-header"
          class="flex flex-col gap-6 motion-safe:transition-[translate,opacity] motion-safe:duration-700 motion-safe:ease-out"
          :class="hidden(headerReveal) ? 'motion-safe:translate-y-5 motion-safe:opacity-0' : ''"
        >
          <p class="text-shop-muted text-[13px] font-medium">{{ t("about.page.eyebrow") }}</p>
          <h1 class="text-shop-ink text-5xl leading-[1.05] font-semibold tracking-tight lg:text-7xl">{{ t("about.page.title") }}</h1>
          <p v-if="about.hero" data-slot="about-excerpt" class="text-shop-muted max-w-md text-xl leading-9 whitespace-pre-line">{{ about.excerpt }}</p>
        </div>
        <div v-if="about.hero" class="mx-auto w-full max-w-96 lg:mx-0 lg:justify-self-end">
          <div
            data-slot="about-hero"
            class="border-shop-line bg-shop-soft aspect-3/4 w-full overflow-hidden rounded-t-[999px] rounded-b-4xl border motion-safe:transition-[clip-path] motion-safe:duration-1100 motion-safe:ease-out"
            :class="headerReveal.armed.value ? (headerReveal.revealed.value ? 'motion-safe:[clip-path:inset(0)]' : 'motion-safe:[clip-path:inset(100%_0_0_0)]') : ''"
          >
            <NuxtImg :src="about.hero.url" :alt="about.hero.alt" :width="about.hero.width" :height="about.hero.height" sizes="384px" loading="eager" fetchpriority="high" decoding="async" class="size-full object-cover" />
          </div>
        </div>
        <p v-else data-slot="about-excerpt" class="text-shop-muted max-w-md text-xl leading-9 whitespace-pre-line lg:pt-14">{{ about.excerpt }}</p>
      </header>

      <ol
        v-if="about.highlights.length"
        ref="list"
        data-slot="about-highlights"
        class="grid gap-8 lg:gap-10"
        :class="columns"
      >
        <li
          v-for="(item, position) in about.highlights"
          :key="position"
          data-slot="about-highlight"
          class="border-shop-line flex flex-col gap-2 border-t pt-5 motion-safe:transition-[translate,opacity] motion-safe:duration-700 motion-safe:ease-out"
          :class="hidden(listReveal) ? 'motion-safe:translate-y-5 motion-safe:opacity-0' : ''"
          :style="listReveal.armed.value ? { transitionDelay: `${position * 90}ms` } : undefined"
        >
          <span class="text-shop-muted text-sm tabular-nums">{{ index(position) }}</span>
          <h2 class="text-shop-ink text-xl font-semibold">{{ item.title }}</h2>
          <p class="text-shop-muted">{{ item.line }}</p>
        </li>
      </ol>
      <hr v-else data-slot="about-rule" class="border-shop-line" >

      <section
        ref="body"
        data-slot="about-body"
        class="gap-8 lg:grid lg:grid-cols-12 motion-safe:transition-opacity motion-safe:duration-700 motion-safe:ease-out"
        :class="hidden(bodyReveal) ? 'motion-safe:opacity-0' : ''"
      >
        <p class="text-shop-muted mb-6 text-[13px] font-medium lg:sticky lg:top-28 lg:col-span-4 lg:mb-0 lg:self-start">{{ t("about.bodyLabel") }}</p>
        <!-- eslint-disable-next-line vue/no-v-html -- the stored value is sanitized on save and is the only thing rendered -->
        <div data-slot="about-richtext" :class="[...bodyClass, 'lg:col-span-8']" v-html="about.bodyHtml" />
      </section>

      <footer data-slot="about-closing" class="border-shop-line flex flex-wrap items-center justify-between gap-6 border-t pt-8">
        <p class="text-shop-ink text-2xl font-medium">{{ t("about.closing.lead") }}</p>
        <NuxtLink
          :to="routes.contact()"
          data-slot="about-contact-link"
          class="bg-shop-inverse text-shop-inverse-ink rounded-shop-pill focus-visible:ring-shop-ring ring-offset-shop-bg inline-flex h-11 items-center gap-3 ps-5 pe-1.5 text-sm font-medium outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-offset-2"
        >
          {{ t("about.closing.link") }}
          <span aria-hidden="true" class="bg-shop-inverse-ink/15 inline-flex size-8 items-center justify-center rounded-full"><IconArrowUpRight class="size-4 rtl:-scale-x-100" /></span>
        </NuxtLink>
      </footer>
    </div>

    <div v-else-if="isPending" data-slot="about-loading" aria-busy="true" class="min-h-96" />
  </div>
</template>
