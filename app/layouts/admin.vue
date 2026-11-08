<script setup lang="ts">
import { Button } from "@/components/ui/button";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { useAdminLiveAlerts } from "~/composables/admin/useAdminLiveAlerts";
import { useAdminNavCounts } from "~/composables/admin/useAdminNavCounts";
import { useAdminPwa } from "~/composables/admin/useAdminPwa";
import { adminDocumentTitle } from "~~/shared/utils/admin-live-inbox";

// The admin shell on the default shadcn look. The sidebar state lives in the `sidebar_state` cookie,
// read during SSR (admin pages are never cached). A page that throws shows an inline alert with Retry
// while the sidebar and top bar stay usable.
const { t, locale } = useI18n();

// The tab title is "(unread) Page · Peyda Admin": the bell's count in the locale's digits, no prefix at 0, so a background tab shows new work.
const { counts, refetchNow } = useAdminNavCounts(computed(() => true));
// New items alert once per batch: toasts, the bell ring and the chime (admin-notifications spec "Live inbox").
useAdminLiveAlerts();
// This locale's manifest link and worker, the install prompt, and the app badge (admin-shell spec "Installable admin app").
useAdminPwa(computed(() => counts.value.inboxUnread ?? 0), refetchNow);
// A getter, so the head re-renders when the count or the locale changes (a template function alone is not tracked).
useHead(() => {
  const unread = counts.value.inboxUnread ?? 0;
  const appName = t("admin.shell.appName");
  const digits = locale.value === "en" ? "en" : "fa";
  return { titleTemplate: (page?: string) => adminDocumentTitle({ page, unread, appName, locale: digits }) };
});
</script>

<template>
  <SidebarProvider>
    <AdminSidebar />
    <SidebarInset>
      <AdminTopBar />
      <AdminPushBanner />
      <!-- SidebarInset already renders the page's <main>; this is its focus target for the skip link. -->
      <div id="admin-main" tabindex="-1" class="flex-1 p-6 outline-none">
        <NuxtErrorBoundary>
          <slot />
          <template #error="{ clearError }">
            <div role="alert" class="flex flex-col items-start gap-3 rounded-lg border p-4">
              <p class="text-sm font-medium">{{ t("admin.shell.pageError") }}</p>
              <Button data-slot="admin-retry" variant="outline" size="sm" @click="clearError()">{{ t("admin.shell.retry") }}</Button>
            </div>
          </template>
        </NuxtErrorBoundary>
      </div>
    </SidebarInset>
    <AdminSessionEndedDialog />
  </SidebarProvider>
</template>
