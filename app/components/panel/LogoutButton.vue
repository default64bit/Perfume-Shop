<script setup lang="ts">
import { IconLogout } from "@tabler/icons-vue";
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
import { Button } from "@/components/ui/button";

const { clear } = useUserSession();
const { t } = useI18n();

const open = ref(false);
const signingOut = ref(false);

async function confirmLogout() {
  if (signingOut.value) return;
  signingOut.value = true;
  await clear();
  // Legacy scaffold, deleted by the admin-shell effort; `/sign-in` has no page yet.
  // eslint-disable-next-line link-checker/valid-route
  await navigateTo("/sign-in");
}
</script>

<template>
  <Button
    type="button"
    variant="ghost"
    size="icon"
    :aria-label="t('profile.logout')"
    @click="open = true"
  >
    <IconLogout />
  </Button>

  <AlertDialog v-model:open="open">
    <AlertDialogContent>
      <AlertDialogHeader>
        <AlertDialogTitle>{{ t("profile.logoutTitle") }}</AlertDialogTitle>
        <AlertDialogDescription>
          {{ t("profile.logoutBody") }}
        </AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel :disabled="signingOut">
          {{ t("profile.cancel") }}
        </AlertDialogCancel>
        <AlertDialogAction
          variant="destructive"
          :disabled="signingOut"
          @click="confirmLogout"
        >
          {{ t("profile.logout") }}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
</template>
