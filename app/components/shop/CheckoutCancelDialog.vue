<script setup lang="ts">
// Confirmation before a pending order is cancelled from the result page (checkout spec "Continue payment and
// cancel"): "Cancel this order? Funds on hold go back to your wallet." Keep order or Esc changes nothing.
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
        <AlertDialogTitle>{{ t("checkout.result.cancelConfirm.title") }}</AlertDialogTitle>
        <AlertDialogDescription>{{ t("checkout.result.cancelConfirm.body") }}</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel class="rounded-shop-pill">{{ t("checkout.result.cancelConfirm.keep") }}</AlertDialogCancel>
        <AlertDialogAction
          data-slot="order-cancel-confirm"
          class="bg-shop-destructive text-shop-inverse-ink rounded-shop-pill hover:bg-shop-destructive hover:opacity-90"
          @click="emit('confirm')"
        >
          {{ t("checkout.result.cancelConfirm.confirm") }}
        </AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
</template>
