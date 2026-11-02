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
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar";
import type { AdminNavItem } from "~~/shared/constants/admin-nav";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { useAdminNav } from "~/composables/admin/useAdminNav";
import { ADMIN_NAV_ICONS } from "./admin-nav-icons";

// The menu is the typed config filtered by the session's permissions and by which pages exist.
// Groups with no visible item are not rendered (no empty headings), so the shell ships with the
// Dashboard only.
const { t, locale } = useI18n();
const { groups, current, hrefFor, countFor } = useAdminNav();
// "Reviews, 12 waiting for verification": the link's accessible name carries the count the badge shows.
const nameFor = (item: AdminNavItem) => {
  const badge = countFor(item);
  if (!badge || !item.countKey) return undefined;
  return t(`admin.nav.counts.${item.countKey}`, {
    label: t(item.labelKey),
    count: toLocaleDigits(
      String(badge.count),
      locale.value === "en" ? "en" : "fa",
    ),
  });
};
const localePath = useLocalePath();
const dashboardHref = computed(() => localePath("/admin"));
</script>

<template>
  <Sidebar side="start" collapsible="icon">
    <nav
      :aria-label="t('admin.shell.menu')"
      class="flex min-h-0 flex-1 flex-col"
    >
      <SidebarHeader class="p-2 group-data-[collapsible=icon]:py-0.5 transition-all flex items-center gap-0 flex-row">
        <!-- Placeholder shop name: the one shared translation key, rendered as plain text. -->
        <img src="/logo.webp" alt="logo" class="size-13 dark:invert-100 shrink-0 object-contain" />
        <!-- <NuxtLink
          :to="dashboardHref"
          class="truncate px-2 py-1.5 text-xl font-bold group-data-[collapsible=icon]:hidden"
        >
          {{ t("shop.name") }}
        </NuxtLink> -->
        <img src="/logo-text.svg" :alt="t('shop.name')" class="h-12 pt-2 w-auto dark:invert-100 group-data-[collapsible=icon]:hidden" />
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup v-for="group in groups" :key="group.group">
          <SidebarGroupLabel v-if="group.group !== 'dashboard'">
            {{ t(`admin.nav.groups.${group.group}`) }}
          </SidebarGroupLabel>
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
                    :aria-current="
                      current?.key === item.key ? 'page' : undefined
                    "
                    :aria-label="nameFor(item)"
                  >
                    <component
                      class="ms-0.5"
                      :is="ADMIN_NAV_ICONS[item.key]"
                      aria-hidden="true"
                    />
                    <span>{{ t(item.labelKey) }}</span>
                  </NuxtLink>
                </SidebarMenuButton>
                <SidebarMenuBadge
                  v-if="countFor(item)"
                  data-slot="admin-nav-count"
                  aria-hidden="true"
                  >{{ countFor(item)!.text }}</SidebarMenuBadge
                >
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter />
    </nav>
  </Sidebar>
</template>
