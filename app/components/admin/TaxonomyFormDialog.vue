<script setup lang="ts">
import { toast } from "vue-sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useTaxonomyMutations } from "~/composables/admin/useAdminTaxonomy";
import type { AdminTaxonomyRow, TaxonomyKind } from "~~/shared/schemas/admin-taxonomy";
import { parseApiError, parseFieldErrors } from "~~/shared/utils/api-error-client";
import { TAXONOMY_UI } from "~~/shared/utils/taxonomy-kinds";

// One self-contained create/edit dialog for scent notes and occasions (admin-taxonomy spec). It owns
// its mutation and only reports back: the list page, the setup checklist and the product form's
// pickers mount it (through the thin per-record wrappers) and react to `created` / `updated`.
const props = defineProps<{ kind: TaxonomyKind; record?: AdminTaxonomyRow | null }>();
const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{ created: [record: AdminTaxonomyRow]; updated: [record: AdminTaxonomyRow] }>();

const { t } = useI18n();
const ns = TAXONOMY_UI[props.kind].namespace;
const { create, update } = useTaxonomyMutations(props.kind);
const nameFa = ref("");
const nameEn = ref("");
const errors = ref<Record<string, string[]>>({});
const pending = computed(() => create.isPending.value || update.isPending.value);
const editing = computed(() => Boolean(props.record));

// Each opening starts from the record being edited (or empty) with no leftover errors.
watch(open, (isOpen) => {
  if (!isOpen) return;
  nameFa.value = props.record?.nameFa ?? "";
  nameEn.value = props.record?.nameEn ?? "";
  errors.value = {};
}, { immediate: true });

// Server message codes to translation keys; anything else reads as a generic invalid value.
const MESSAGE_KEYS: Record<string, string> = { required: "required", too_long: "tooLong", duplicate_name: "duplicateName" };
const message = (field: string) => {
  const code = errors.value[field]?.[0];
  return code ? t(`${ns}.errors.${MESSAGE_KEYS[code] ?? "invalid"}`) : "";
};

async function submit() {
  errors.value = {};
  const blank: Record<string, string[]> = {};
  if (!nameFa.value.trim()) blank.nameFa = ["required"];
  if (!nameEn.value.trim()) blank.nameEn = ["required"];
  if (Object.keys(blank).length > 0) {
    errors.value = blank;
    return;
  }
  const input = { nameFa: nameFa.value, nameEn: nameEn.value };
  try {
    if (props.record) {
      const record = await update.mutateAsync({ id: props.record.id, input });
      toast.success(t(`${ns}.toast.updated`));
      open.value = false;
      emit("updated", record);
    } else {
      const record = await create.mutateAsync(input);
      toast.success(t(`${ns}.toast.created`));
      open.value = false;
      emit("created", record);
    }
  } catch (error) {
    const fieldErrors = parseFieldErrors(error);
    if (Object.keys(fieldErrors).length > 0) errors.value = fieldErrors;
    else if (parseApiError(error).status !== 401 && parseApiError(error).status !== 403) toast.error(t(`${ns}.toast.saveFailed`));
  }
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{{ editing ? t(`${ns}.dialog.editTitle`) : t(`${ns}.dialog.createTitle`) }}</DialogTitle>
      </DialogHeader>
      <form class="grid gap-4" novalidate @submit.prevent="submit">
        <div class="grid gap-1.5">
          <Label :for="`${kind}-name-fa`">{{ t(`${ns}.dialog.nameFa`) }}</Label>
          <Input :id="`${kind}-name-fa`" v-model="nameFa" dir="rtl" autocomplete="off" :aria-invalid="Boolean(errors.nameFa)" :aria-describedby="errors.nameFa ? `${kind}-name-fa-error` : undefined" />
          <p v-if="errors.nameFa" :id="`${kind}-name-fa-error`" class="text-destructive text-sm" role="alert">{{ message("nameFa") }}</p>
        </div>
        <div class="grid gap-1.5">
          <Label :for="`${kind}-name-en`">{{ t(`${ns}.dialog.nameEn`) }}</Label>
          <Input :id="`${kind}-name-en`" v-model="nameEn" dir="ltr" autocomplete="off" :aria-invalid="Boolean(errors.nameEn)" :aria-describedby="errors.nameEn ? `${kind}-name-en-error` : undefined" />
          <p v-if="errors.nameEn" :id="`${kind}-name-en-error`" class="text-destructive text-sm" role="alert">{{ message("nameEn") }}</p>
        </div>
        <DialogFooter>
          <Button type="button" variant="outline" @click="open = false">{{ t(`${ns}.dialog.cancel`) }}</Button>
          <Button type="submit" :disabled="pending">{{ editing ? t(`${ns}.dialog.save`) : t(`${ns}.dialog.create`) }}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
