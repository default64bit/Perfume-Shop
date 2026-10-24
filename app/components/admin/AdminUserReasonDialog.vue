<script setup lang="ts">
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { USER_REASON_MAX, USER_REASON_MIN } from "~~/shared/schemas/admin-users";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";

// Disable, Enable and Remove admin access (admin-users spec): each asks for a required internal
// reason (trimmed, 3 to 500 characters) that is never shown to the person. The dialog is the
// confirmation. It never closes itself on a failed request: the page keeps it open with the reason.
const props = defineProps<{ action: "disable" | "enable" | "demote"; name: string; pending: boolean }>();
const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{ confirm: [reason: string] }>();

const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const reason = ref("");
const error = ref<"tooShort" | "tooLong" | null>(null);
const trimmed = computed(() => reason.value.trim());
const counter = computed(() => t("admin.users.dialogs.reason.counter", { count: toLocaleDigits(String(reason.value.length), digits.value), max: toLocaleDigits(String(USER_REASON_MAX), digits.value) }));

// Each opening starts empty.
watch(open, (isOpen) => {
  if (!isOpen) return;
  reason.value = "";
  error.value = null;
});
watch(reason, () => (error.value = null));

function submit() {
  if (props.pending) return;
  if (trimmed.value.length < USER_REASON_MIN) error.value = "tooShort";
  else if (trimmed.value.length > USER_REASON_MAX) error.value = "tooLong";
  else emit("confirm", trimmed.value);
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="sm:max-w-md" :data-slot="`user-${action}-dialog`">
      <DialogHeader>
        <DialogTitle>{{ t(`admin.users.dialogs.${action}.title`, { name }) }}</DialogTitle>
        <DialogDescription>{{ t(`admin.users.dialogs.${action}.description`) }}</DialogDescription>
      </DialogHeader>
      <form class="grid gap-4" novalidate @submit.prevent="submit">
        <div class="grid gap-1.5">
          <Label for="user-reason">{{ t("admin.users.dialogs.reason.label") }}</Label>
          <Textarea
            id="user-reason"
            v-model="reason"
            rows="4"
            :maxlength="USER_REASON_MAX"
            :aria-invalid="Boolean(error)"
            :aria-describedby="error ? 'user-reason-error user-reason-counter' : 'user-reason-counter'"
          />
          <div class="flex items-start justify-between gap-2 text-sm">
            <p v-if="error" id="user-reason-error" class="text-destructive" role="alert">{{ t(`admin.users.dialogs.reason.errors.${error}`, { min: toLocaleDigits(String(USER_REASON_MIN), digits) }) }}</p>
            <span v-else />
            <span id="user-reason-counter" class="text-muted-foreground shrink-0 tabular-nums" data-slot="reason-counter">{{ counter }}</span>
          </div>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" :disabled="pending" @click="open = false">{{ t("admin.users.dialogs.cancel") }}</Button>
          <Button type="submit" :variant="action === 'enable' ? 'default' : 'destructive'" :loading="pending">{{ t(`admin.users.dialogs.${action}.confirm`) }}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
