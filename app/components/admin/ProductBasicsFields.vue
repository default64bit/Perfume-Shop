<script setup lang="ts">
import { errorMessageKey } from "~/utils/product-form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useProductFormContext } from "~/composables/admin/product-form-context";

// Names, descriptions and the slug (the Basics tab). Persian fields are always right-to-left and
// English left-to-right, whatever the interface language.
const { t } = useI18n();
const { form, errors, canEdit, clearError } = useProductFormContext();
const message = (field: string) => (errors[field] ? t(`admin.products.form.errors.${errorMessageKey(errors[field]!)}`) : "");
const fields = [
  { key: "nameFa", dir: "rtl", textarea: false },
  { key: "nameEn", dir: "ltr", textarea: false },
  { key: "descriptionFa", dir: "rtl", textarea: true },
  { key: "descriptionEn", dir: "ltr", textarea: true },
] as const;
const text = (key: (typeof fields)[number]["key"]) => form[key];
function onInput(key: (typeof fields)[number]["key"], value: string | number) {
  form[key] = String(value);
  clearError(key);
}
function onSlug(value: string | number) {
  form.slug = String(value);
  form.slugTouched = true;
  clearError("slug");
}
</script>

<template>
  <fieldset :disabled="!canEdit('basics')" class="grid gap-4" :aria-describedby="canEdit('basics') ? undefined : 'basics-readonly'">
    <p v-if="!canEdit('basics')" id="basics-readonly" class="text-muted-foreground text-sm">{{ t("admin.products.form.sectionReadOnly") }}</p>
    <div class="grid gap-4 sm:grid-cols-2">
      <div v-for="field in fields.filter((f) => !f.textarea)" :key="field.key" class="grid gap-1.5">
        <Label :for="`product-${field.key}`">{{ t(`admin.products.form.basics.${field.key}`) }}</Label>
        <Input :id="`product-${field.key}`" :model-value="text(field.key)" :dir="field.dir" :aria-invalid="Boolean(errors[field.key])" :aria-describedby="errors[field.key] ? `product-${field.key}-error` : undefined" @update:model-value="onInput(field.key, $event)" />
        <p v-if="errors[field.key]" :id="`product-${field.key}-error`" class="text-destructive text-sm" role="alert">{{ message(field.key) }}</p>
      </div>
    </div>
    <div class="grid gap-4 sm:grid-cols-2">
      <div v-for="field in fields.filter((f) => f.textarea)" :key="field.key" class="grid gap-1.5">
        <Label :for="`product-${field.key}`">{{ t(`admin.products.form.basics.${field.key}`) }}</Label>
        <Textarea :id="`product-${field.key}`" :model-value="text(field.key)" :dir="field.dir" rows="5" :aria-invalid="Boolean(errors[field.key])" :aria-describedby="errors[field.key] ? `product-${field.key}-error` : undefined" @update:model-value="onInput(field.key, $event)" />
        <p v-if="errors[field.key]" :id="`product-${field.key}-error`" class="text-destructive text-sm" role="alert">{{ message(field.key) }}</p>
      </div>
    </div>
    <div class="grid gap-1.5">
      <Label for="product-slug">{{ t("admin.products.form.basics.slug") }}</Label>
      <Input id="product-slug" :model-value="form.slug" dir="ltr" autocomplete="off" :aria-invalid="Boolean(errors.slug)" aria-describedby="product-slug-hint" @update:model-value="onSlug" />
      <p v-if="errors.slug" class="text-destructive text-sm" role="alert">{{ message("slug") }}</p>
      <p id="product-slug-hint" class="text-muted-foreground text-xs" dir="ltr">{{ form.slug ? t("admin.products.form.basics.slugHint", { slug: form.slug }) : t("admin.products.form.basics.slugEmpty") }}</p>
    </div>
  </fieldset>
</template>
