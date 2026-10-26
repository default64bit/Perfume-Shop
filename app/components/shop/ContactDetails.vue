<script setup lang="ts">
// The Contact page's stack of configured details (contact-page spec "Layout" and "Unconfigured values are
// omitted"): email, phone with the hours beneath, address with an optional maps link, messaging pills, social
// links. Only configured values render; hours and address show the active language alone; nothing is invented.
import { IconArrowUpRight } from "@tabler/icons-vue";
import type { SiteInfo } from "~~/shared/schemas/site-info";
import { telHref } from "~~/shared/utils/contact-page";
import { localizedContact } from "~~/shared/utils/site-info";

const props = defineProps<{ info: SiteInfo | undefined }>();
const { t, locale } = useI18n();
const contact = computed(() => props.info?.contact);
const local = computed(() => localizedContact(props.info, locale.value === "en" ? "en" : "fa"));
const messaging = computed(() => props.info?.links?.messaging ?? []);
const social = computed(() => props.info?.links?.social ?? []);

const labelClass = "text-shop-muted text-[13px]";
const valueClass = "text-shop-ink text-2xl font-medium break-all underline-offset-4 hover:underline";
const external = { target: "_blank", rel: "noopener noreferrer" } as const;
</script>

<template>
  <div v-if="contact?.email || contact?.phone || local.hours || local.address || messaging.length || social.length" data-slot="contact-details" class="flex flex-col gap-8">
    <div v-if="contact?.email" data-slot="contact-email" class="flex flex-col gap-1">
      <span :class="labelClass">{{ t("contact.details.email") }}</span>
      <a :href="`mailto:${contact.email}`" dir="ltr" :class="[valueClass, 'text-start']">{{ contact.email }}</a>
    </div>

    <div v-if="contact?.phone" data-slot="contact-phone" class="flex flex-col gap-1">
      <span :class="labelClass">{{ t("contact.details.phone") }}</span>
      <a :href="telHref(contact.phone)" dir="ltr" :class="[valueClass, 'text-start']">{{ contact.phone }}</a>
      <p v-if="local.hours" data-slot="contact-hours" class="text-shop-muted text-sm whitespace-pre-line">{{ local.hours }}</p>
    </div>
    <div v-else-if="local.hours" data-slot="contact-hours-block" class="flex flex-col gap-1">
      <span :class="labelClass">{{ t("contact.details.hours") }}</span>
      <p data-slot="contact-hours" class="text-shop-ink whitespace-pre-line">{{ local.hours }}</p>
    </div>

    <div v-if="local.address" data-slot="contact-address" class="flex flex-col gap-1">
      <span :class="labelClass">{{ t("contact.details.address") }}</span>
      <p class="text-shop-ink whitespace-pre-line">{{ local.address }}</p>
      <a v-if="local.mapsUrl" data-slot="contact-maps" :href="local.mapsUrl" v-bind="external" class="text-shop-ink w-fit text-sm underline underline-offset-4">{{ t("contact.details.maps") }}</a>
    </div>

    <ul v-if="messaging.length" data-slot="contact-messaging" class="flex flex-wrap gap-3">
      <li v-for="link in messaging" :key="`${link.platform}-${link.url}`">
        <a
          :href="link.url"
          v-bind="external"
          class="bg-shop-inverse text-shop-inverse-ink rounded-shop-pill focus-visible:ring-shop-ring ring-offset-shop-bg inline-flex h-11 items-center gap-3 ps-5 pe-1.5 text-sm font-medium outline-none hover:opacity-90 focus-visible:ring-2 focus-visible:ring-offset-2"
        >
          {{ link.platform }}
          <span aria-hidden="true" class="bg-shop-inverse-ink/15 inline-flex size-8 items-center justify-center rounded-full"><IconArrowUpRight class="size-4 rtl:-scale-x-100" /></span>
        </a>
      </li>
    </ul>

    <div v-if="social.length" data-slot="contact-social" class="flex flex-col gap-2">
      <span :class="labelClass">{{ t("contact.details.follow") }}</span>
      <ul class="flex flex-wrap gap-x-5 gap-y-1">
        <li v-for="link in social" :key="`${link.platform}-${link.url}`">
          <a :href="link.url" v-bind="external" class="text-shop-ink underline underline-offset-4">{{ link.platform }}</a>
        </li>
      </ul>
    </div>
  </div>
</template>
