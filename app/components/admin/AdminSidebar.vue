<script setup lang="ts">
import { IconLayoutDashboard } from "@tabler/icons-vue";
import { Sidebar, SidebarContent, SidebarFooter, SidebarGroup, SidebarGroupContent, SidebarHeader, SidebarMenu, SidebarMenuButton, SidebarMenuItem } from "@/components/ui/sidebar";
import { localizedPath } from "~~/shared/utils/locale-path";

// Only the Dashboard exists in the shell; the nav-config ticket replaces this list with the typed,
// permission-gated config.
const { t, locale } = useI18n();
const route = useRoute();
const dashboard = computed(() => localizedPath("/admin", locale.value === "en" ? "en" : "fa"));
const dashboardActive = computed(() => route.path.replace(/\/+$/, "").toLowerCase() === dashboard.value);
</script>

<template>
  <Sidebar side="start" collapsible="icon">
    <SidebarHeader>
      <!-- Placeholder shop name: the one shared translation key, rendered as plain text. -->
      <NuxtLink :to="dashboard" class="truncate px-2 py-1.5 text-base font-semibold group-data-[collapsible=icon]:hidden">
        {{ t("shop.name") }}
      </NuxtLink>
    </SidebarHeader>
    <SidebarContent>
      <SidebarGroup>
        <SidebarGroupContent>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton as-child :is-active="dashboardActive" :tooltip="t('admin.dashboard.title')">
                <NuxtLink :to="dashboard" :aria-current="dashboardActive ? 'page' : undefined">
                  <IconLayoutDashboard aria-hidden="true" />
                  <span>{{ t("admin.dashboard.title") }}</span>
                </NuxtLink>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
    </SidebarContent>
    <SidebarFooter />
  </Sidebar>
</template>
