<script setup lang="ts">
// Confirmation before an address is removed. Removing never touches past orders (they keep their own
// delivery details), and the dialog says so. Cancel or Esc changes nothing.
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

const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{ confirm: [] }>();
const { t } = useI18n();
</script>

<template>
  <AlertDialog v-model:open="open">
    <AlertDialogContent class="rounded-shop-panel bg-shop-popover text-shop-ink border-shop-line shadow-shop-xl border">
      <AlertDialogHeader>
        <AlertDialogTitle>{{ t("profile.addresses.removeConfirm.title") }}</AlertDialogTitle>
        <AlertDialogDescription>{{ t("profile.addresses.removeConfirm.body") }}</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel class="rounded-shop-pill">{{ t("profile.addresses.removeConfirm.cancel") }}</AlertDialogCancel>
        <AlertDialogAction
          data-slot="address-remove-confirm"
          class="bg-shop-destructive text-shop-inverse-ink rounded-shop-pill hover:bg-shop-destructive hover:opacity-90"
          @click="emit('confirm')"
        >
          {{ t("profile.addresses.removeConfirm.confirm") }}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
</template>
