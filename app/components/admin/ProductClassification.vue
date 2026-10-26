<script setup lang="ts">
import { errorMessageKey } from "~/utils/product-form";
import { IconBuildingStore, IconCalendarEvent, IconFlower, IconGenderBigender, IconTemperature } from "@tabler/icons-vue";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import ProductChipPicker from "~/components/admin/ProductChipPicker.vue";
import { useProductFormContext } from "~/composables/admin/product-form-context";

// The five Cards of the Classification tab: brand, scent notes, occasions, gender, temperature. The
// "New ..." buttons need the matching manage permission; everything is read-only without edit rights.
const { t } = useI18n();
const { form, errors, canEdit, clearError } = useProductFormContext();
const { session } = useAuthSession();
const has = (key: string) => (session.value?.loggedIn ? (session.value.user?.permissions ?? []) : []).includes(key);
const disabled = computed(() => !canEdit("classification"));
const error = (field: string) => (errors[field] ? t(`admin.products.form.errors.${errorMessageKey(errors[field]!)}`) : "");

const chip = (on: boolean) => cn("rounded-full border px-3 py-1 text-sm transition-colors disabled:opacity-50", on ? "bg-primary text-primary-foreground border-primary" : "hover:bg-muted");
const brand = computed({ get: () => form.brandId, set: (value) => { form.brandId = (value as string | null) ?? null; clearError("brandId"); } });
const notes = computed({ get: () => form.noteIds, set: (value) => { form.noteIds = value as string[]; clearError("noteIds"); } });
const occasions = computed({ get: () => form.occasionIds, set: (value) => { form.occasionIds = value as string[]; clearError("occasionIds"); } });
</script>

<template>
  <fieldset :disabled="disabled" class="grid gap-4">
    <p v-if="disabled" class="text-muted-foreground text-sm">{{ t("admin.products.form.sectionReadOnly") }}</p>
    <Card data-card="brand">
      <CardHeader>
        <CardTitle class="flex items-center gap-2"><IconBuildingStore class="size-5" aria-hidden="true" />{{ t("admin.products.form.classification.brand.title") }}</CardTitle>
        <CardDescription>{{ t("admin.products.form.classification.brand.hint") }}</CardDescription>
      </CardHeader>
      <CardContent>
        <ProductChipPicker v-model="brand" kind="brands" :can-create="has('manage-brands')" :disabled="disabled" />
        <p v-if="errors.brandId" class="text-destructive mt-2 text-sm" role="alert">{{ error("brandId") }}</p>
      </CardContent>
    </Card>
    <Card data-card="notes">
      <CardHeader>
        <CardTitle class="flex items-center gap-2"><IconFlower class="size-5" aria-hidden="true" />{{ t("admin.products.form.classification.notes.title") }}</CardTitle>
        <CardDescription>{{ t("admin.products.form.classification.notes.hint") }}</CardDescription>
      </CardHeader>
      <CardContent>
        <ProductChipPicker v-model="notes" kind="scent-notes" multiple :can-create="has('manage-scent-notes')" :disabled="disabled" />
        <p v-if="errors.noteIds" class="text-destructive mt-2 text-sm" role="alert">{{ error("noteIds") }}</p>
      </CardContent>
    </Card>
    <Card data-card="occasions">
      <CardHeader>
        <CardTitle class="flex items-center gap-2"><IconCalendarEvent class="size-5" aria-hidden="true" />{{ t("admin.products.form.classification.occasions.title") }}</CardTitle>
        <CardDescription>{{ t("admin.products.form.classification.occasions.hint") }}</CardDescription>
      </CardHeader>
      <CardContent>
        <ProductChipPicker v-model="occasions" kind="occasions" multiple :can-create="has('manage-occasions')" :disabled="disabled" />
        <p v-if="errors.occasionIds" class="text-destructive mt-2 text-sm" role="alert">{{ error("occasionIds") }}</p>
      </CardContent>
    </Card>
    <Card data-card="gender">
      <CardHeader>
        <CardTitle class="flex items-center gap-2"><IconGenderBigender class="size-5" aria-hidden="true" />{{ t("admin.products.form.classification.gender.title") }}</CardTitle>
        <CardDescription>{{ t("admin.products.form.classification.gender.hint") }}</CardDescription>
      </CardHeader>
      <CardContent class="flex flex-wrap gap-2" role="group" :aria-label="t('admin.products.form.classification.gender.title')">
        <button v-for="value in (['women', 'men', 'both'] as const)" :key="value" type="button" :disabled="disabled" :aria-pressed="form.gender === value" :class="chip(form.gender === value)" @click="form.gender = form.gender === value ? '' : value">{{ t(`admin.products.gender.${value}`) }}</button>
      </CardContent>
    </Card>
    <Card data-card="temperature">
      <CardHeader>
        <CardTitle class="flex items-center gap-2"><IconTemperature class="size-5" aria-hidden="true" />{{ t("admin.products.form.classification.temperature.title") }}</CardTitle>
        <CardDescription>{{ t("admin.products.form.classification.temperature.hint") }}</CardDescription>
      </CardHeader>
      <CardContent class="flex flex-wrap gap-2" role="group" :aria-label="t('admin.products.form.classification.temperature.title')">
        <button v-for="value in (['cold', 'warm'] as const)" :key="value" type="button" :disabled="disabled" :aria-pressed="form.temperature === value" :class="chip(form.temperature === value)" @click="form.temperature = form.temperature === value ? '' : value">{{ t(`admin.products.temperature.${value}`) }}</button>
      </CardContent>
    </Card>
  </fieldset>
</template>
