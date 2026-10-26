<script setup lang="ts">
import { toast } from "vue-sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useBottleSizeMutations } from "~/composables/admin/useAdminBottleSizes";
import { bottleSizeInputSchema, type AdminBottleSizeRow } from "~~/shared/schemas/admin-bottle-sizes";
import { parseApiError, parseFieldErrors } from "~~/shared/utils/api-error-client";

// The create dialog of Bottle sizes (admin-bottle-sizes spec): one field, the size in millilitres.
// A new size is always disabled ("staged"). It owns its mutation and only reports back with `created`.
const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{ created: [size: AdminBottleSizeRow] }>();

const { t } = useI18n();
const { create } = useBottleSizeMutations();
const sizeMl = ref("");
const errors = ref<Record<string, string[]>>({});
const pending = computed(() => create.isPending.value);

// Each opening starts empty with no leftover errors.
watch(open, (isOpen) => {
  if (!isOpen) return;
  sizeMl.value = "";
  errors.value = {};
}, { immediate: true });

// Server message codes to translation keys; anything else reads as a generic invalid value.
const MESSAGE_KEYS: Record<string, string> = { required: "required", invalid: "invalid", out_of_range: "outOfRange", duplicate_size: "duplicateSize" };
const message = computed(() => {
  const code = errors.value.sizeMl?.[0];
  return code ? t(`admin.bottleSizes.errors.${MESSAGE_KEYS[code] ?? "invalid"}`) : "";
});

async function submit() {
  errors.value = {};
  // The same schema the server uses, so an obviously wrong value never costs a request.
  const checked = bottleSizeInputSchema.safeParse({ sizeMl: sizeMl.value });
  if (!checked.success) {
    errors.value = { sizeMl: [checked.error.issues[0]?.message ?? "invalid"] };
    return;
  }
  try {
    const size = await create.mutateAsync({ sizeMl: checked.data.sizeMl });
    toast.success(t("admin.bottleSizes.toast.created"));
    open.value = false;
    emit("created", size);
  } catch (error) {
    const fieldErrors = parseFieldErrors(error);
    const parsed = parseApiError(error);
    if (Object.keys(fieldErrors).length > 0) errors.value = fieldErrors;
    else if (parsed.status !== 401 && parsed.status !== 403) toast.error(t("admin.bottleSizes.toast.saveFailed"));
  }
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{{ t("admin.bottleSizes.dialog.createTitle") }}</DialogTitle>
        <DialogDescription>{{ t("admin.bottleSizes.dialog.description") }}</DialogDescription>
      </DialogHeader>
      <form class="grid gap-4" novalidate @submit.prevent="submit">
        <div class="grid gap-1.5">
          <Label for="bottle-size-ml">{{ t("admin.bottleSizes.dialog.sizeMl") }}</Label>
          <Input
            id="bottle-size-ml"
            v-model="sizeMl"
            dir="ltr"
            inputmode="numeric"
            autocomplete="off"
            :aria-invalid="Boolean(errors.sizeMl)"
            :aria-describedby="errors.sizeMl ? 'bottle-size-ml-error' : undefined"
          />
          <p v-if="errors.sizeMl" id="bottle-size-ml-error" class="text-destructive text-sm" role="alert">{{ message }}</p>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" @click="open = false">{{ t("admin.bottleSizes.dialog.cancel") }}</Button>
          <Button type="submit" :disabled="pending">{{ t("admin.bottleSizes.dialog.create") }}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
