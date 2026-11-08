<script setup lang="ts">
// The public Contact page (contact-page spec): a shared-cached SEO page, identical bytes for every visitor. The
// configured details come from the site-info feed and are awaited before the page renders, so nothing shifts; a
// failed read simply leaves them out. The form and everything per-visitor (token, pre-fill, order line) are client-only.
import { contactAlternates, orderNumberFromQuery } from "~~/shared/utils/contact-page";

const { t } = useI18n();
const route = useRoute();
const site = useSiteConfig();
const siteInfo = useSiteInfo();
await siteInfo.settled();

const orderNumber = computed(() => orderNumberFromQuery(route.query.order));
const lead = computed(() => t("contact.page.lead"));

useSeoMeta({
  titleTemplate: "%s",
  title: () => `${t("contact.page.title")} | ${t("nuxtSiteConfig.name")}`,
  description: () => lead.value,
  ogTitle: () => `${t("contact.page.title")} | ${t("nuxtSiteConfig.name")}`,
  ogDescription: () => lead.value,
});
useHead({ link: () => contactAlternates(site.url ?? "").map(({ hreflang, href }) => ({ rel: "alternate", hreflang, href })) });
</script>

<template>
  <div data-page="contact" class="px-shop-page mx-auto max-w-[calc(1312px+2*var(--spacing-shop-page))] py-12 lg:py-20">
    <div class="grid items-start gap-12 lg:grid-cols-2 lg:gap-16">
      <div class="flex flex-col gap-10">
        <header class="flex flex-col gap-3">
          <p class="text-shop-muted text-[13px] font-medium">{{ t("contact.page.eyebrow") }}</p>
          <h1 class="text-shop-ink text-4xl font-semibold lg:text-6xl">{{ t("contact.page.title") }}</h1>
          <p class="text-shop-muted max-w-md text-lg">{{ lead }}</p>
        </header>
        <ContactDetails :info="siteInfo.info.value" />
      </div>
      <ContactForm :order-number="orderNumber" />
    </div>
  </div>
</template>
