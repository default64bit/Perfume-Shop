<script setup lang="ts">
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import { useAdminNav } from "~/composables/admin/useAdminNav";
import { ADMIN_NAV_ICONS } from "./admin-nav-icons";

// The menu is the typed config filtered by the session's permissions and by which pages exist.
// Groups with no visible item are not rendered (no empty headings), so the shell ships with the
// Dashboard only.
const { t } = useI18n();
const { groups, current, hrefFor } = useAdminNav();
const localePath = useLocalePath();
const dashboardHref = computed(() => localePath("/admin"));
</script>

<template>
  <Sidebar side="start" collapsible="icon">
    <nav :aria-label="t('admin.shell.menu')" class="flex min-h-0 flex-1 flex-col">
      <SidebarHeader>
        <!-- Placeholder shop name: the one shared translation key, rendered as plain text. -->
        <NuxtLink
          :to="dashboardHref"
          class="truncate px-2 py-1.5 text-base font-semibold group-data-[collapsible=icon]:hidden"
        >
          {{ t("shop.name") }}
        </NuxtLink>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup v-for="group in groups" :key="group.group">
          <SidebarGroupLabel v-if="group.group !== 'dashboard'">{{
            t(`admin.nav.groups.${group.group}`)
          }}</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem v-for="item in group.items" :key="item.key">
                <SidebarMenuButton
                  as-child
                  :is-active="current?.key === item.key"
                  :tooltip="t(item.labelKey)"
                >
                  <NuxtLink
                    :to="hrefFor(item)"
                    :aria-current="current?.key === item.key ? 'page' : undefined"
                  >
                    <component
                      class="ms-0.5"
                      :is="ADMIN_NAV_ICONS[item.key]"
                      aria-hidden="true"
                    />
                    <span>{{ t(item.labelKey) }}</span>
                  </NuxtLink>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter />
    </nav>
  </Sidebar>
</template>
