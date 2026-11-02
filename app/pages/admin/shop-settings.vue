<script setup lang="ts">
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ADMIN_NAV_ICONS } from "~/components/admin/admin-nav-icons";
import AdminCheckoutClosedAlert from "~/components/admin/AdminCheckoutClosedAlert.vue";
import ShopSettingsDeliveryCard from "~/components/admin/ShopSettingsDeliveryCard.vue";
import ShopSettingsGiftWrapCard from "~/components/admin/ShopSettingsGiftWrapCard.vue";
import ShopSettingsTrackingCard from "~/components/admin/ShopSettingsTrackingCard.vue";
import { useAdminShopSettings } from "~/composables/admin/useAdminShopSettings";
import { formatDateTime } from "~~/shared/utils/format-date";

// Shop settings (admin-shop-settings spec): the four checkout settings in three cards, each saved on its
// own. `view-shop-settings` opens the page; the manage keys decide which cards can be edited, and the
// server refuses an edit without the key whatever the page shows.
definePageMeta({ permission: "view-shop-settings" });

const { t, locale } = useI18n();
useHead({ title: () => t("admin.nav.items.shopSettings") });
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const { session } = useAuthSession();
const permissions = computed(() => (session.value?.loggedIn ? (session.value.user?.permissions ?? []) : []));
const canManageDelivery = computed(() => permissions.value.includes("manage-delivery-settings"));
const canManageGiftWrap = computed(() => permissions.value.includes("manage-gift-wrap-settings"));

const query = useAdminShopSettings();
const settings = computed(() => query.data.value);
const lastChanged = computed(() => (settings.value?.updatedByName ? t("admin.shopSettings.lastChanged", { name: settings.value.updatedByName, time: formatDateTime(settings.value.updatedAt, digits.value) }) : null));
</script>

<template>
  <AdminPageHeader :title="t('admin.nav.items.shopSettings')" :icon="ADMIN_NAV_ICONS['shop-settings']">
    <div class="grid max-w-3xl gap-4 mx-auto">
      <div v-if="query.isError.value && !settings" class="grid justify-items-start gap-2 rounded-lg border p-4 text-sm" role="alert">
        <p>{{ t("admin.shopSettings.loadError") }}</p>
        <Button type="button" variant="outline" size="sm" @click="query.refetch()">{{ t("admin.shopSettings.retry") }}</Button>
      </div>
      <div v-else-if="!settings" class="grid gap-4" aria-busy="true">
        <Skeleton v-for="n in 3" :key="n" class="h-56 w-full rounded-xl" />
      </div>
      <template v-else>
        <AdminCheckoutClosedAlert v-if="!settings.deliveryConfigured" />
        <p v-if="lastChanged" class="text-muted-foreground text-sm" data-slot="last-changed">{{ lastChanged }}</p>
        <ShopSettingsDeliveryCard :settings="settings" :can-edit="canManageDelivery" />
        <ShopSettingsGiftWrapCard :settings="settings" :can-edit="canManageGiftWrap" />
        <ShopSettingsTrackingCard :settings="settings" :can-edit="canManageDelivery" />
      </template>
    </div>
  </AdminPageHeader>
</template>
