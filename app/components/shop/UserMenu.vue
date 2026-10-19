<script setup lang="ts">
import {
  IconHeart,
  IconLogout,
  IconPackage,
  IconShieldLock,
  IconUser,
  IconWallet,
} from "@tabler/icons-vue";
import { toast } from "vue-sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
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
const confirmOpen = ref(false);

// Items are concentric with the panel: the panel radius minus the panel padding (0.5rem).
const ITEM =
  "min-h-11 gap-3 rounded-[calc(var(--radius-shop-panel)-0.5rem)] px-3 text-[15px] [&_svg]:size-5";

const initial = computed(() => props.givenName?.trim().charAt(0) || null);

async function onSignOut() {
  confirmOpen.value = false;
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
      <!-- `isolate`: the shadcn Avatar's `::after` uses mix-blend-mode, which would otherwise isolate the
           whole header and stop the scrim (header overlays) from blurring the page behind it. -->
      <button
        type="button"
        :aria-label="t('nav.accountMenu')"
        class="focus-visible:ring-shop-ring ring-offset-shop-bg relative isolate rounded-full outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
        :class="menuOpen && 'z-20'"
      >
        <Avatar class="size-10">
          <AvatarFallback
            class="bg-shop-inverse text-shop-inverse-ink text-[15px] font-medium"
          >
            <span v-if="initial">{{ initial }}</span>
            <IconUser v-else aria-hidden="true" :size="18" />
          </AvatarFallback>
        </Avatar>
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuContent
      align="end"
      class="rounded-shop-panel bg-shop-popover border-shop-line shadow-shop-lg w-56 p-2"
    >
      <DropdownMenuItem as-child :class="ITEM">
        <NuxtLink :to="routes.profile()">
          <IconUser aria-hidden="true" />{{ t("nav.profile") }}
        </NuxtLink>
      </DropdownMenuItem>
      <DropdownMenuItem as-child :class="ITEM">
        <NuxtLink :to="routes.orders()">
          <IconPackage aria-hidden="true" />{{ t("nav.orders") }}
        </NuxtLink>
      </DropdownMenuItem>
      <DropdownMenuItem as-child :class="ITEM">
        <NuxtLink :to="routes.wallet()">
          <IconWallet aria-hidden="true" />{{ t("nav.wallet") }}
        </NuxtLink>
      </DropdownMenuItem>
      <DropdownMenuItem as-child :class="ITEM">
        <NuxtLink :to="routes.favorites()">
          <IconHeart aria-hidden="true" />{{ t("nav.favorites") }}
        </NuxtLink>
      </DropdownMenuItem>
      <!-- A full page load: the admin surface is a separate document. -->
      <DropdownMenuItem v-if="isAdmin" as-child :class="ITEM">
        <a :href="routes.admin()">
          <IconShieldLock aria-hidden="true" />{{ t("nav.adminPanel") }}
        </a>
      </DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem
        variant="destructive"
        :class="ITEM"
        @select="confirmOpen = true"
      >
        <IconLogout aria-hidden="true" />{{ t("nav.signOut") }}
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>

  <AlertDialog v-model:open="confirmOpen">
    <AlertDialogContent
      class="rounded-shop-panel bg-shop-popover text-shop-ink border-shop-line shadow-shop-xl border"
    >
      <AlertDialogHeader>
        <AlertDialogTitle>{{ t("auth.signOutTitle") }}</AlertDialogTitle>
        <AlertDialogDescription>
          {{ t("auth.signOutBody") }}
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel class="rounded-shop-pill">
          {{ t("auth.cancel") }}
        </AlertDialogCancel>
        <AlertDialogAction
          class="bg-shop-destructive text-shop-inverse-ink rounded-shop-pill hover:bg-shop-destructive hover:opacity-90"
          @click="onSignOut"
        >
          {{ t("nav.signOut") }}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
</template>
