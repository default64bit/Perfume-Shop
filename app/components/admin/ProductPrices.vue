<script setup lang="ts">
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { useProductFormContext } from "~/composables/admin/product-form-context";
import { cleanPriceInput, errorMessageKey } from "~/utils/product-form";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";

// One price per enabled bottle size, stacked, each an input group with a "Toman" addon. Whole Toman
// only; an empty field means no price for that size (a draft may have some or none).
const { t, locale } = useI18n();
const { form, errors, canEdit, clearError, enabledSizes } = useProductFormContext();
const digits = (value: number) => toLocaleDigits(String(value), locale.value === "en" ? "en" : "fa");
const message = (field: string) => {
  const code = errors[field];
  if (!code) return "";
  return code === "invalid" ? t("admin.products.form.prices.invalid") : t(`admin.products.form.errors.${errorMessageKey(code)}`);
};
function onInput(sizeId: string, value: string | number) {
  form.prices[sizeId] = cleanPriceInput(String(value));
  clearError(`prices.${sizeId}`);
}
</script>

<template>
  <fieldset :disabled="!canEdit('prices')" class="grid gap-4">
    <p class="text-muted-foreground text-sm">{{ canEdit("prices") ? t("admin.products.form.prices.hint") : t("admin.products.form.sectionReadOnly") }}</p>
    <p v-if="enabledSizes.length === 0" class="text-muted-foreground rounded-lg border border-dashed p-4 text-sm" data-slot="no-sizes">{{ t("admin.products.form.prices.none") }}</p>
    <div v-for="size in enabledSizes" :key="size.id" class="grid gap-1.5">
      <Label :for="`price-${size.id}`">{{ t("admin.products.form.prices.size", { ml: digits(size.sizeMl) }) }}</Label>
      <InputGroup>
        <InputGroupInput :id="`price-${size.id}`" :model-value="form.prices[size.id] ?? ''" dir="ltr" inputmode="numeric" autocomplete="off" placeholder="0" :aria-invalid="Boolean(errors[`prices.${size.id}`])" :aria-describedby="errors[`prices.${size.id}`] ? `price-${size.id}-error` : undefined" @update:model-value="onInput(size.id, $event)" />
        <InputGroupAddon align="inline-end">{{ t("admin.products.form.prices.toman") }}</InputGroupAddon>
      </InputGroup>
      <p v-if="errors[`prices.${size.id}`]" :id="`price-${size.id}-error`" class="text-destructive text-sm" role="alert">{{ message(`prices.${size.id}`) }}</p>
    </div>
  </fieldset>
</template>
