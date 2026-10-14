<script setup lang="ts">
import { adminNavItems } from '@/components/admin/admin-nav'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from '@/components/ui/sidebar'

const { t, localeProperties } = useI18n()
const localePath = useLocalePath()
const route = useRoute()

useHead({
  htmlAttrs: {
    lang: () => localeProperties.value.language?.split('-')[0] ?? 'fa',
    dir: () => (localeProperties.value.dir === 'rtl' ? 'rtl' : 'ltr'),
  },
})

const links = computed(() =>
  adminNavItems.map((item) => ({
    ...item,
    to: localePath(item.path),
    label: item.key === 'discounts' ? t('admin.discounts') : t(`admin.${item.key}`),
  })),
)

function isActive(item: { to: string, exact?: boolean }) {
  const path = route.path.replace(/\/$/, '') || '/'
  const target = item.to.replace(/\/$/, '') || '/'
  if (item.exact) return path === target
  return path === target || path.startsWith(`${target}/`)
}
</script>

<template>
  <SidebarProvider class="h-svh overflow-hidden">
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <div
              class="flex w-full min-w-0 items-center gap-3 overflow-hidden p-2 transition-[padding,gap] duration-200 group-data-[collapsible=icon]:gap-0 group-data-[collapsible=icon]:p-0"
            >
              <span
                class="flex size-8 shrink-0 items-center justify-center rounded-md bg-sidebar-primary text-xs font-bold text-sidebar-primary-foreground"
              >
                A
              </span>
              <span
                class="min-w-0 flex-1 truncate text-base font-semibold transition-opacity duration-200 group-data-[collapsible=icon]:pointer-events-none group-data-[collapsible=icon]:opacity-0"
              >
                {{ t('admin.title') }}
              </span>
            </div>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              <SidebarMenuItem v-for="link in links" :key="link.path">
                <SidebarMenuButton
                  as-child
                  :is-active="isActive(link)"
                  :tooltip="link.label"
                >
                  <NuxtLink
                    :to="link.to"
                    :aria-current="isActive(link) ? 'page' : undefined"
                  >
                    <component :is="link.icon" class="size-4 shrink-0" />
                    <span>{{ link.label }}</span>
                  </NuxtLink>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter
        class="flex flex-row items-center justify-between gap-2 p-2 group-data-[collapsible=icon]:flex-col"
      >
        <AdminAppearanceSwitch />
        <span class="text-xs text-sidebar-foreground/60 group-data-[collapsible=icon]:hidden">
          {{ t('brand') }}
        </span>
      </SidebarFooter>
    </Sidebar>

    <SidebarInset class="flex min-h-0 flex-col overflow-x-clip overflow-y-auto">
      <header
        class="sticky top-0 z-20 flex shrink-0 items-center justify-between gap-2 border-b border-border bg-background p-3"
      >
        <SidebarTrigger />
        <div class="flex items-center gap-2">
          <AdminLanguageSwitch />
          <AdminNotificationsMenu />
          <AdminProfileMenu />
        </div>
      </header>
      <div class="flex min-w-0 flex-1 flex-col p-4 md:p-6">
        <slot />
      </div>
    </SidebarInset>
    <Toaster position="top-center" />
  </SidebarProvider>
</template>
