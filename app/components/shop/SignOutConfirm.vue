<script setup lang="ts">
// The sign-out confirmation and the sign-out itself (storefront-shell spec, "Auth slot"): shared by
// the avatar menu and the footer Account column (the only Sign out on phones), so both behave
// identically. Nothing is sent until the visitor confirms; Cancel or Esc leaves the session alone.
// Confirming calls the logout mutation, toasts, leaves the cart untouched and stays on the page
// unless it is a private user route or the admin panel, which navigates home. A failure toasts and
// changes nothing (no retry).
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
import { isPrivateUserOrAdminPath } from "~~/shared/utils/nav";

const open = defineModel<boolean>("open", { required: true });

const { t } = useI18n();
const route = useRoute();
const routes = useShopRoutes();
const signOut = useSignOut();

async function onSignOut() {
  open.value = false;
  try {
    await signOut.mutateAsync();
  } catch {
    toast.error(t("auth.signOutFailed"));
    return;
  }
  toast.success(t("auth.signedOut"));
  if (isPrivateUserOrAdminPath(route.path)) await navigateTo(routes.home());
}
</script>

<template>
  <AlertDialog v-model:open="open">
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
