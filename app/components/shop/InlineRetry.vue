<script setup lang="ts">
// An inline failure with a Retry, for a part of a page whose own query failed while the rest (the
// heading, the navigation, the other sections) stays. Same look as the section-level one.
defineProps<{ message: string }>();
const emit = defineEmits<{ retry: [] }>();
const { t } = useI18n();
</script>

<template>
  <div role="alert" data-slot="profile-error" class="bg-shop-surface border-shop-line rounded-shop-card flex flex-col items-start gap-3 border p-5">
    <p class="text-shop-ink text-sm">{{ message }}</p>
    <ShopButton variant="outline" data-slot="profile-retry" @click="emit('retry')">{{ t("profile.error.retry") }}</ShopButton>
  </div>
</template>
