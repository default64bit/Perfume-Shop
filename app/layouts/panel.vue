<script setup lang="ts">
import { IconArticle, IconExternalLink } from "@tabler/icons-vue";
import { panelNavIcons } from "@/components/panel/panel-nav";
import { panelSections, roleCanOpen, sectionForPath } from "~~/shared/access";
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupContent,
  SidebarFooter,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarSeparator,
  SidebarTrigger,
} from "@/components/ui/sidebar";

const { data } = useAuth();
const requestFetch = useRequestFetch();
const notDeterminedCountReady = useNotDeterminedCount();
const { displayName, logoSrc } = useFirmBranding();
type VcAdminStepState = {
  required: boolean;
  storedPhones: string[];
  choices: string[];
};
const { data: vcAdminStep } = await useAsyncData("vc-admin-step", () => {
  if (data.value?.role !== "SUPER_ADMIN") {
    return Promise.resolve<VcAdminStepState>({
      required: false,
      storedPhones: [],
      choices: [],
    });
  }
  return requestFetch<VcAdminStepState>("/api/vc-admin-step");
});
const showVcAdminStep = computed(() => vcAdminStep.value?.required === true);
const { count: notDeterminedCount } = await notDeterminedCountReady;
const { locale, t } = useI18n();
const role = computed(() =>
  typeof data.value?.role === "string" ? data.value.role : undefined,
);
const sections = computed(() =>
  panelSections.filter((section) => roleCanOpen(role.value, section)),
);
const language = computed(() => (locale.value === "en" ? "en" : "fa"));
const route = useRoute();
const runtimeConfig = useRuntimeConfig();
const strapiAdminUrl = computed(() => {
  const configured = String(runtimeConfig.public.strapiAdminUrl || "").trim();
  return configured.replace(/\/$/, "");
});
const showLandingCmsLink = computed(
  () =>
    (role.value === "VC_ADMIN" || role.value === "SUPER_ADMIN") &&
    Boolean(strapiAdminUrl.value),
);

watch(
  () => route.path,
  () => {
    void refreshNotDeterminedCount();
  },
);

function formatMenuCount(count: number) {
  return count > 99 ? "99+" : String(count);
}

function sectionTooltip(section: (typeof sections.value)[number]) {
  const label = section.label[language.value];
  if (section.path !== "/panel/review" || notDeterminedCount.value <= 0) {
    return label;
  }
  return t("nav.reviewOpenCount", {
    label,
    count: formatMenuCount(notDeterminedCount.value),
  });
}

function reviewAriaLabel(section: (typeof sections.value)[number]) {
  if (section.path !== "/panel/review" || notDeterminedCount.value <= 0) {
    return undefined;
  }
  return t("nav.reviewOpenCount", {
    label: section.label[language.value],
    count: formatMenuCount(notDeterminedCount.value),
  });
}

function sectionIsCurrent(path: string) {
  return sectionForPath(route.path)?.path === path;
}

function separatorBefore(path: string, index: number) {
  return index > 0 && (path === "/panel/review" || path === "/panel/settings");
}
</script>

<template>
  <PanelVcAdminStep
    v-if="showVcAdminStep"
    :choices="vcAdminStep?.choices ?? []"
  />
  <SidebarProvider v-else class="h-svh overflow-hidden">
    <Sidebar collapsible="icon">
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <div
              class="flex w-full min-w-0 items-center gap-4 overflow-hidden p-2 transition-[padding,gap] duration-200 ease-linear motion-reduce:transition-none group-data-[collapsible=icon]:gap-0 group-data-[collapsible=icon]:p-0"
            >
              <div
                class="relative flex size-8 shrink-0 items-center justify-center"
              >
                <span
                  class="bg-sidebar-accent absolute size-[3.25rem] rounded-full transition-[opacity,transform] duration-200 ease-linear motion-reduce:transition-none group-data-[collapsible=icon]:scale-75 group-data-[collapsible=icon]:opacity-0"
                  aria-hidden="true"
                />
                <img
                  :src="logoSrc"
                  alt=""
                  width="32"
                  height="32"
                  class="relative size-8 min-w-8 aspect-square object-contain transition-transform duration-200 ease-linear motion-reduce:transition-none scale-[0.875] group-data-[collapsible=icon]:scale-100"
                  data-testid="firm-brand-logo"
                  aria-hidden="true"
                />
              </div>
              <span
                class="min-w-0 flex-1 truncate text-2xl font-extrabold transition-opacity duration-200 ease-linear motion-reduce:transition-none group-data-[collapsible=icon]:pointer-events-none group-data-[collapsible=icon]:opacity-0"
                data-testid="firm-brand-name"
              >
                {{ displayName }}
              </span>
            </div>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        <SidebarGroup>
          <SidebarGroupContent>
            <SidebarMenu>
              <template
                v-for="(section, index) in sections"
                :key="section.path"
              >
                <SidebarMenuItem v-if="separatorBefore(section.path, index)">
                  <SidebarSeparator />
                </SidebarMenuItem>
                <SidebarMenuItem>
                  <SidebarMenuButton
                    as-child
                    :is-active="sectionIsCurrent(section.path)"
                    :tooltip="sectionTooltip(section)"
                    :class="
                      section.path === '/panel/review' && notDeterminedCount > 0
                        ? 'pe-8'
                        : undefined
                    "
                  >
                    <NuxtLink
                      :to="section.path"
                      :aria-current="
                        sectionIsCurrent(section.path) ? 'page' : undefined
                      "
                      :aria-label="reviewAriaLabel(section)"
                    >
                      <component
                        :is="panelNavIcons[section.path]"
                        class="size-5! shrink-0"
                        :size="16"
                      />
                      <span>{{ section.label[language] }}</span>
                    </NuxtLink>
                  </SidebarMenuButton>
                  <SidebarMenuBadge
                    v-if="
                      section.path === '/panel/review' && notDeterminedCount > 0
                    "
                    class="bg-sidebar-primary text-sidebar-primary-foreground! peer-hover/menu-button:text-sidebar-primary-foreground! peer-data-active/menu-button:text-sidebar-primary-foreground! rounded-full!"
                    data-testid="review-not-determined-count"
                    aria-hidden="true"
                  >
                    {{ formatMenuCount(notDeterminedCount) }}
                  </SidebarMenuBadge>
                </SidebarMenuItem>
              </template>
              <SidebarMenuItem v-if="showLandingCmsLink">
                <SidebarSeparator />
              </SidebarMenuItem>
              <SidebarMenuItem v-if="showLandingCmsLink">
                <SidebarMenuButton
                  as-child
                  :tooltip="t('nav.landingCms')"
                >
                  <a
                    :href="strapiAdminUrl"
                    target="_blank"
                    rel="noopener noreferrer"
                    data-testid="landing-cms-link"
                  >
                    <IconArticle class="size-5! shrink-0" :size="16" />
                    <span>{{ t("nav.landingCms") }}</span>
                    <IconExternalLink
                      class="ms-auto size-4! shrink-0 opacity-60"
                      :size="14"
                      aria-hidden="true"
                    />
                  </a>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter
        class="flex flex-row items-center justify-between gap-2 group-data-[collapsible=icon]:flex-col"
      >
        <AppearanceSwitch />
        <PanelLogoutButton />
      </SidebarFooter>
    </Sidebar>
    <SidebarInset
      class="flex min-h-0 flex-col overflow-x-clip overflow-y-auto [scrollbar-gutter:stable]"
    >
      <header
        class="bg-background sticky top-0 z-20 flex shrink-0 items-center justify-between gap-2 border-be p-3"
      >
        <SidebarTrigger />
        <div class="flex gap-2 items-center">
          <LanguageSwitch class="ms-auto" />
          <PanelNotificationsMenu />
          <PanelProfileMenu />
        </div>
      </header>
      <div class="flex min-w-0 flex-1 flex-col p-6">
        <slot />
      </div>
    </SidebarInset>
  </SidebarProvider>
</template>
