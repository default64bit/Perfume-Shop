<script setup lang="ts">
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import DashboardGrid from "~/components/admin/dashboard/DashboardGrid.vue";
import { useAdminDashboardPreferences } from "~/composables/admin/useAdminDashboard";

// The Dashboard (admin-dashboard spec): every admin sees the default layout filtered by what their role may see,
// or a clear message when nothing is left. The page needs no permission; the server filters every module again.
const { t } = useI18n();
useHead({ title: () => t("admin.dashboard.title") });
const query = useAdminDashboardPreferences();
const modules = computed(() => query.data.value?.modules ?? []);
</script>

<template>
  <AdminPageHeader :title="t('admin.dashboard.title')">
    <div v-if="query.isError.value" role="alert" data-slot="dashboard-error" class="flex flex-col items-start gap-3">
      <p class="text-muted-foreground text-sm">{{ t("admin.dashboard.loadFailed") }}</p>
      <Button type="button" variant="outline" size="sm" @click="query.refetch()">{{ t("admin.dashboard.retry") }}</Button>
    </div>
    <div v-else-if="!query.data.value" data-slot="dashboard-loading" class="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-6">
      <Skeleton v-for="n in 3" :key="n" class="h-48 md:col-span-1 lg:col-span-2" />
    </div>
    <p v-else-if="modules.length === 0" data-slot="dashboard-no-modules" class="text-muted-foreground text-sm">{{ t("admin.dashboard.empty") }}</p>
    <DashboardGrid v-else :modules="modules" />
  </AdminPageHeader>
</template>
