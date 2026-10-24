<script setup lang="ts">
import AdminCheckoutClosedAlert from "~/components/admin/AdminCheckoutClosedAlert.vue";
import { useCheckoutStatus } from "~/composables/admin/useAdminShopSettings";

// Placeholder (admin-shell spec): replaced by the real page when the feature is built. Until then it
// already carries the checkout-closed warning the Orders page owns.
definePageMeta({ permission: "view-orders" });
const { session } = useAuthSession();
const status = useCheckoutStatus();
const canOpenSettings = computed(() => (session.value?.loggedIn ? (session.value.user?.permissions ?? []) : []).includes("view-shop-settings"));
</script>

<template>
  <div class="flex w-full flex-col gap-4">
    <AdminCheckoutClosedAlert v-if="status.data.value && !status.data.value.deliveryConfigured" :link="canOpenSettings" />
    <AdminPlaceholderPage nav-key="orders" />
  </div>
</template>
