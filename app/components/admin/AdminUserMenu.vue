<script setup lang="ts">
import { IconBellCog, IconBuildingStore, IconCheck, IconDownload, IconLanguage, IconLogout, IconMoon, IconSun } from "@tabler/icons-vue";
import { toast } from "vue-sonner";
import { useAdminInstall } from "~/composables/admin/useAdminInstall";
import { removeThisBrowserPush } from "~/composables/admin/useAdminPush";
import { Avatar, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { localizedPath } from "~~/shared/utils/locale-path";

const { t, locale } = useI18n();
const { user } = useAuthSession();
const signOut = useSignOut();
const { options } = useLocaleSwitch();
const { isDark, setDark } = useAppearance();
const install = useAdminInstall();
const flags = { fa: "/flags/fa.png", en: "/flags/en.png" } as const;

const settingsPath = computed(() => localizedPath("/admin/account/notifications", locale.value === "en" ? "en" : "fa"));
const home = computed(() => localizedPath("/", locale.value === "en" ? "en" : "fa"));
const name = computed(() => [user.value?.givenName, user.value?.familyName].filter(Boolean).join(" ").trim() || t("admin.shell.userFallback"));

// The language and theme switches live here (admin-shell spec "Top bar and user menu"). Language options are real
// links keeping path, query and hash; the theme is the shared two-state preference, and its item keeps the menu open.
// Leaving the admin is always a full page load (surface isolation), never a client navigation.
const backToShop = () => navigateTo(home.value, { external: true });

async function onSignOut() {
  // This browser stops receiving pushes first, while the session can still authorize it. Never blocks or fails sign-out.
  await removeThisBrowserPush().catch(() => undefined);
  try {
    await signOut.mutateAsync();
  } catch {
    toast.error(t("admin.shell.signOutFailed"));
    return;
  }
  // The toast must show on the storefront page that the hard navigation loads.
  try {
    sessionStorage.setItem("flash-toast", "signedOut");
  } catch {
    // Storage may be unavailable; signing out still succeeded.
  }
  await navigateTo(home.value, { external: true });
}
</script>

<template>
  <DropdownMenu>
    <DropdownMenuTrigger as-child>
      <button type="button" :aria-label="t('admin.shell.userMenu')" class="focus-visible:ring-ring rounded-full outline-none focus-visible:ring-2">
        <Avatar class="size-8">
          <AvatarImage src="/images/admin-avatar-default.webp" alt="" role="presentation" width="64" height="64" />
        </Avatar>
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" class="w-56">
      <DropdownMenuLabel data-slot="admin-user-label" class="truncate">{{ name }}</DropdownMenuLabel>
      <DropdownMenuSeparator />
      <DropdownMenuItem as-child>
        <NuxtLink :to="settingsPath"><IconBellCog aria-hidden="true" />{{ t("admin.shell.notificationSettings") }}</NuxtLink>
      </DropdownMenuItem>
      <DropdownMenuItem v-if="install.state.value === 'prompt'" data-slot="admin-install-item" @select="install.install()">
        <IconDownload aria-hidden="true" />{{ t("admin.shell.installApp") }}
      </DropdownMenuItem>
      <DropdownMenuSub>
        <DropdownMenuSubTrigger data-slot="admin-language-trigger"><IconLanguage aria-hidden="true" />{{ t("language.switch.label") }}</DropdownMenuSubTrigger>
        <DropdownMenuSubContent class="w-40" :aria-label="t('language.switch.menuLabel')">
          <DropdownMenuItem v-for="option in options" :key="option.code" as-child>
            <NuxtLink :to="option.href" :lang="option.code" :hreflang="option.code" :aria-current="option.current ? 'true' : undefined" data-slot="admin-language-option">
              <img :src="flags[option.code]" alt="" width="16" height="16" class="size-4 rounded-full" >
              <span>{{ t(`language.options.${option.code}.name`) }}</span>
              <IconCheck v-if="option.current" aria-hidden="true" class="ms-auto" />
            </NuxtLink>
          </DropdownMenuItem>
        </DropdownMenuSubContent>
      </DropdownMenuSub>
      <DropdownMenuCheckboxItem :model-value="isDark" data-slot="admin-theme-item" @update:model-value="setDark(Boolean($event))" @select.prevent>
        <IconSun aria-hidden="true" class="dark:hidden" /><IconMoon aria-hidden="true" class="hidden dark:block" />{{ t("theme.switch.label") }}
      </DropdownMenuCheckboxItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem @select="backToShop"><IconBuildingStore aria-hidden="true" />{{ t("admin.shell.backToShop") }}</DropdownMenuItem>
      <DropdownMenuItem @select="onSignOut"><IconLogout aria-hidden="true" />{{ t("admin.shell.signOut") }}</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
