<script setup lang="ts">
import { toast } from "vue-sonner";
import { Avatar, AvatarImage } from "@/components/ui/avatar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { localizedPath } from "~~/shared/utils/locale-path";

const { t, locale } = useI18n();
const { user } = useAuthSession();
const signOut = useSignOut();

const settingsPath = computed(() => localizedPath("/admin/account/notifications", locale.value === "en" ? "en" : "fa"));
const home = computed(() => localizedPath("/", locale.value === "en" ? "en" : "fa"));
const name = computed(() => [user.value?.givenName, user.value?.familyName].filter(Boolean).join(" ").trim() || t("admin.shell.userFallback"));

// Leaving the admin is always a full page load (surface isolation), never a client navigation.
const backToShop = () => navigateTo(home.value, { external: true });

async function onSignOut() {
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
    <DropdownMenuContent align="end" class="w-52">
      <DropdownMenuLabel data-slot="admin-user-label" class="truncate">{{ name }}</DropdownMenuLabel>
      <DropdownMenuSeparator />
      <DropdownMenuItem as-child>
        <NuxtLink :to="settingsPath">{{ t("admin.shell.notificationSettings") }}</NuxtLink>
      </DropdownMenuItem>
      <DropdownMenuItem @select="backToShop">{{ t("admin.shell.backToShop") }}</DropdownMenuItem>
      <DropdownMenuItem @select="onSignOut">{{ t("admin.shell.signOut") }}</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
