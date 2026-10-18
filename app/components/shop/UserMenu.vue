<script setup lang="ts">
import { IconUser } from "@tabler/icons-vue";
import { toast } from "vue-sonner";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { isPrivateUserOrAdminPath } from "~~/shared/utils/nav";

const props = defineProps<{ givenName: string | null; isAdmin: boolean }>();

const { t } = useI18n();
const route = useRoute();
const routes = useShopRoutes();
const signOut = useSignOut();
const menuOpen = useHeaderOverlay("avatar");

const initial = computed(() => props.givenName?.trim().charAt(0) || null);

async function onSignOut() {
  try {
    await signOut.mutateAsync();
  } catch {
    toast.error(t("auth.signOutFailed"));
    return;
  }
  toast.success(t("auth.signedOut"));
  // Stay on the page unless it is a private user route or the admin panel.
  if (isPrivateUserOrAdminPath(route.path)) await navigateTo(routes.home());
}
</script>

<template>
  <DropdownMenu v-model:open="menuOpen">
    <DropdownMenuTrigger as-child>
      <button
        type="button"
        :aria-label="t('nav.accountMenu')"
        class="focus-visible:ring-shop-ring ring-offset-shop-bg rounded-full outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
      >
        <Avatar class="size-10">
          <AvatarFallback class="bg-shop-inverse text-shop-inverse-ink text-[15px] font-medium">
            <span v-if="initial">{{ initial }}</span>
            <IconUser v-else aria-hidden="true" :size="18" />
          </AvatarFallback>
        </Avatar>
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" class="rounded-shop-panel bg-shop-popover border-shop-line shadow-shop-lg w-52 p-2">
      <DropdownMenuItem as-child>
        <NuxtLink :to="routes.profile()">{{ t("nav.profile") }}</NuxtLink>
      </DropdownMenuItem>
      <DropdownMenuItem as-child>
        <NuxtLink :to="routes.orders()">{{ t("nav.orders") }}</NuxtLink>
      </DropdownMenuItem>
      <DropdownMenuItem as-child>
        <NuxtLink :to="routes.wallet()">{{ t("nav.wallet") }}</NuxtLink>
      </DropdownMenuItem>
      <DropdownMenuItem as-child>
        <NuxtLink :to="routes.favorites()">{{ t("nav.favorites") }}</NuxtLink>
      </DropdownMenuItem>
      <!-- A full page load: the admin surface is a separate document. -->
      <DropdownMenuItem v-if="isAdmin" as-child>
        <a :href="routes.admin()">{{ t("nav.adminPanel") }}</a>
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem @select="onSignOut">{{ t("nav.signOut") }}</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
