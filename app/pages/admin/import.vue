<script setup lang="ts">
import { ADMIN_NAV_ICONS } from "~/components/admin/admin-nav-icons";

// Import catalog (admin-catalog-import spec): the permanent admin page for the bulk catalog import. This slice
// only registers the page behind `import-catalog`; the upload, preview and commit arrive in later slices.
definePageMeta({ permission: "import-catalog" });

const { t } = useI18n();
useHead({ title: () => t("admin.importCatalog.title") });
</script>

<template>
  <div class="flex flex-col gap-6">
    <AdminPageHeader :title="t('admin.importCatalog.title')" :icon="ADMIN_NAV_ICONS.import" />
  </div>
</template>
