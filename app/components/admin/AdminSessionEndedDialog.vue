<script setup lang="ts">
import { AlertDialog, AlertDialogAction, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { useAdminSessionStore } from "~/stores/admin-session";
import { localizedPath } from "~~/shared/utils/locale-path";

// One non-dismissible dialog when any admin API call answered 401. No auto-redirect (unsaved work
// stays visible), no timers and no sign-in form here: re-signing in happens in the storefront.
const { t, locale } = useI18n();
const store = useAdminSessionStore();
const toShop = () => navigateTo(localizedPath("/", locale.value === "en" ? "en" : "fa"), { external: true });
</script>

<template>
  <AlertDialog :open="store.ended">
    <AlertDialogContent @escape-key-down.prevent>
      <AlertDialogHeader>
        <AlertDialogTitle>{{ t("admin.session.endedTitle") }}</AlertDialogTitle>
        <AlertDialogDescription>{{ t("admin.session.endedBody") }}</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogAction data-slot="admin-session-ended-action" @click.prevent="toShop">{{ t("admin.session.endedAction") }}</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
</template>
