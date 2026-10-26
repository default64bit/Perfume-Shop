<script setup lang="ts">
import { IconArrowDown, IconArrowUp, IconTrash } from "@tabler/icons-vue";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useProductFormContext } from "~/composables/admin/product-form-context";
import { errorMessageKey, newRowKey } from "~/utils/product-form";

// The optional bilingual label/value rows. Every field has its label above it; the Persian and
// English fields sit side by side.
const { t } = useI18n();
const { form, errors, canEdit, clearError } = useProductFormContext();
const message = (field: string) => (errors[field] ? t(`admin.products.form.errors.${errorMessageKey(errors[field]!)}`) : "");
const fields = [
  ["labelFa", "rtl"],
  ["labelEn", "ltr"],
  ["valueFa", "rtl"],
  ["valueEn", "ltr"],
] as const;

const add = () => form.detailRows.push({ id: newRowKey(), labelFa: "", valueFa: "", labelEn: "", valueEn: "" });
function move(index: number, by: -1 | 1) {
  const target = index + by;
  if (target < 0 || target >= form.detailRows.length) return;
  const rows = form.detailRows;
  [rows[index], rows[target]] = [rows[target]!, rows[index]!];
}
const remove = (index: number) => form.detailRows.splice(index, 1);
function edit(index: number, field: (typeof fields)[number][0], value: string | number) {
  form.detailRows[index]![field] = String(value);
  clearError(`detailRows.${index}.${field}`);
}
</script>

<template>
  <fieldset :disabled="!canEdit('details')" class="grid gap-4">
    <p class="text-muted-foreground text-sm">{{ canEdit("details") ? t("admin.products.form.details.hint") : t("admin.products.form.sectionReadOnly") }}</p>
    <div v-for="(row, index) in form.detailRows" :key="row.id" class="grid gap-3 rounded-lg border p-3" data-slot="detail-row">
      <div class="flex items-center justify-between">
        <span class="text-sm font-medium">{{ t("admin.products.form.details.row", { n: index + 1 }) }}</span>
        <div class="flex items-center gap-1">
          <Button type="button" variant="ghost" size="icon-sm" :disabled="index === 0" :aria-label="t('admin.products.form.details.moveUp')" @click="move(index, -1)"><IconArrowUp aria-hidden="true" /></Button>
          <Button type="button" variant="ghost" size="icon-sm" :disabled="index === form.detailRows.length - 1" :aria-label="t('admin.products.form.details.moveDown')" @click="move(index, 1)"><IconArrowDown aria-hidden="true" /></Button>
          <Button type="button" variant="ghost" size="icon-sm" :aria-label="t('admin.products.form.details.remove')" @click="remove(index)"><IconTrash aria-hidden="true" /></Button>
        </div>
      </div>
      <div class="grid gap-3 sm:grid-cols-2">
        <div v-for="[field, dir] in fields" :key="field" class="grid gap-1.5">
          <Label :for="`${row.id}-${field}`">{{ t(`admin.products.form.details.${field}`) }}</Label>
          <Input :id="`${row.id}-${field}`" :model-value="row[field]" :dir="dir" :aria-invalid="Boolean(errors[`detailRows.${index}.${field}`])" @update:model-value="edit(index, field, $event)" />
          <p v-if="errors[`detailRows.${index}.${field}`]" class="text-destructive text-sm" role="alert">{{ message(`detailRows.${index}.${field}`) }}</p>
        </div>
      </div>
    </div>
    <div v-if="canEdit('details')"><Button type="button" variant="outline" size="sm" @click="add">{{ t("admin.products.form.details.add") }}</Button></div>
  </fieldset>
</template>
