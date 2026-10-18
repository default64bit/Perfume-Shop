<script setup lang="ts">
// In-place message for a read that came back 403 (permission lost while the page was open). The
// shared failure handler has already refreshed the session, so the menu re-gates on its own.
const { t } = useI18n();
</script>

<template>
  <div role="alert" data-slot="admin-forbidden" class="rounded-lg border p-4 text-sm">
    <p class="font-medium">{{ t("admin.session.forbiddenTitle") }}</p>
    <p class="text-muted-foreground mt-1">{{ t("admin.session.forbiddenBody") }}</p>
  </div>
</template>
