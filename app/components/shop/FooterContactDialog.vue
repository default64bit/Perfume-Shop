<script setup lang="ts">
// Lists only configured contact data, in the active locale (no cross-locale substitution). It always ends with a
// "Send a message" link to the Contact page, which carries the order number when opened from an order.
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { SiteInfo } from "~~/shared/schemas/site-info";
import { localizedContact } from "~~/shared/utils/site-info";

const props = defineProps<{ info: SiteInfo | undefined; orderNumber?: number | string }>();
const open = defineModel<boolean>("open", { default: false });
const { t, locale } = useI18n();
const routes = useShopRoutes();
const local = computed(() => localizedContact(props.info, locale.value === "en" ? "en" : "fa"));
const contact = computed(() => props.info?.contact);
const messaging = computed(() => props.info?.links?.messaging ?? []);
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="bg-shop-popover text-shop-ink border-shop-line rounded-shop-panel shadow-shop-lg">
      <DialogTitle>{{ t("footer.contactTitle") }}</DialogTitle>
      <DialogDescription class="sr-only">{{ t("footer.contactTitle") }}</DialogDescription>
      <dl class="grid gap-3">
        <div v-if="contact?.phone">
          <dt class="text-shop-muted text-xs">{{ t("footer.contactPhone") }}</dt>
          <dd><a :href="`tel:${contact.phone}`" dir="ltr" class="underline">{{ contact.phone }}</a></dd>
        </div>
        <div v-if="contact?.email">
          <dt class="text-shop-muted text-xs">{{ t("footer.contactEmail") }}</dt>
          <dd><a :href="`mailto:${contact.email}`" dir="ltr" class="underline">{{ contact.email }}</a></dd>
        </div>
        <div v-if="local.hours">
          <dt class="text-shop-muted text-xs">{{ t("footer.contactHours") }}</dt>
          <dd class="whitespace-pre-line">{{ local.hours }}</dd>
        </div>
        <div v-if="local.address">
          <dt class="text-shop-muted text-xs">{{ t("footer.contactAddress") }}</dt>
          <dd class="whitespace-pre-line">{{ local.address }}</dd>
        </div>
        <div v-if="messaging.length">
          <dt class="text-shop-muted text-xs">{{ t("footer.contactMessaging") }}</dt>
          <dd class="flex flex-wrap gap-x-4">
            <a v-for="link in messaging" :key="link.url" :href="link.url" target="_blank" rel="noopener noreferrer" class="underline">{{ link.platform }}</a>
          </dd>
        </div>
      </dl>
      <NuxtLink :to="routes.contact(orderNumber)" data-slot="contact-dialog-send" class="text-shop-ink focus-visible:ring-shop-ring w-fit rounded-sm font-medium underline underline-offset-4 outline-none focus-visible:ring-2" @click="open = false">{{ t("footer.contactSend") }}</NuxtLink>
    </DialogContent>
  </Dialog>
</template>
