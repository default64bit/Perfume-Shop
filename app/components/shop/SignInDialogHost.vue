<script setup lang="ts">
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

// The single host of the global sign-in dialog. The phone/code steps are the authentication UI
// ticket's; the shell owns the open state, the title and focus return to the opener.
const { t } = useI18n();
const dialog = useSignInDialog();
const heading = ref({ title: t("auth.signIn.title"), description: t("auth.signIn.description") });

const open = computed({
  get: () => dialog.isOpen.value,
  set: (value: boolean) => {
    if (!value) dialog.close("dismissed");
  },
});

let opener: HTMLElement | null = null;
watch(
  () => dialog.isOpen.value,
  (isOpen) => {
    // Reka restores focus only for a DialogTrigger, so remember the opener ourselves.
    if (isOpen && import.meta.client) opener = document.activeElement as HTMLElement | null;
  },
);

function restoreFocus(event: Event) {
  event.preventDefault();
  opener?.focus();
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent
      class="rounded-shop-panel bg-shop-popover border-shop-line shadow-shop-xl max-h-[calc(100dvh-2rem)] w-[min(420px,calc(100vw-2rem))] max-w-none overflow-y-auto p-6 sm:max-w-none"
      @close-auto-focus="restoreFocus"
    >
      <DialogHeader>
        <DialogTitle>{{ heading.title }}</DialogTitle>
        <DialogDescription>{{ heading.description }}</DialogDescription>
      </DialogHeader>
      <SignInForm @heading="heading = $event" />
    </DialogContent>
  </Dialog>
</template>
