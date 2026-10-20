<script setup lang="ts">
import { IconArrowDown, IconArrowUp, IconStar, IconStarFilled, IconTrash } from "@tabler/icons-vue";
import { Button } from "@/components/ui/button";
import AdminImageField, { type ImageFieldValue } from "~/components/admin/AdminImageField.vue";
import { useProductFormContext } from "~/composables/admin/product-form-context";
import { newSlotKey, type ImageSlot } from "~/utils/product-form";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";

// The Images tab: up to ten images in a list, each a shared image slot (pick a file, upload, preview,
// alt text in both languages) with controls to choose the primary image, reorder and remove. Alt text
// is only required to publish, so a draft may leave it empty.
const MAX_IMAGES = 10;
const { t, locale } = useI18n();
const { form, canEdit, setUploading } = useProductFormContext();
const digits = (value: number) => toLocaleDigits(String(value), locale.value === "en" ? "en" : "fa");

const filledCount = computed(() => form.images.filter((slot) => slot.value).length);
// No explicit primary means the first image is primary.
const primaryId = computed(() => form.primaryMediaObjectId ?? form.images.find((slot) => slot.value)?.value?.mediaObjectId ?? null);
const isPrimary = (slot: ImageSlot) => Boolean(slot.value) && slot.value!.mediaObjectId === primaryId.value;

const add = () => form.images.push({ key: newSlotKey(), value: null });
function removeAt(index: number) {
  const [slot] = form.images.splice(index, 1);
  if (slot?.value && slot.value.mediaObjectId === form.primaryMediaObjectId) form.primaryMediaObjectId = null;
  if (slot) setUploading(slot.key, false);
}
// Clearing a picked image drops its place in the list; a brand-new empty slot just stays empty.
function onValue(index: number, slot: ImageSlot, value: ImageFieldValue | null) {
  if (value === null && slot.value !== null) removeAt(index);
  else slot.value = value;
}
function move(index: number, by: -1 | 1) {
  const target = index + by;
  if (target < 0 || target >= form.images.length) return;
  const list = form.images;
  [list[index], list[target]] = [list[target]!, list[index]!];
}
const makePrimary = (slot: ImageSlot) => {
  if (slot.value) form.primaryMediaObjectId = slot.value.mediaObjectId;
};
</script>

<template>
  <fieldset :disabled="!canEdit('images')" class="grid gap-4">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <p class="text-muted-foreground max-w-prose text-sm">{{ canEdit("images") ? t("admin.products.form.images.hint") : t("admin.products.form.sectionReadOnly") }}</p>
      <span class="text-muted-foreground text-sm" data-slot="image-counter" dir="ltr">{{ t("admin.products.form.images.counter", { count: digits(filledCount), max: digits(MAX_IMAGES) }) }}</span>
    </div>
    <p v-if="form.images.length === 0" class="text-muted-foreground rounded-lg border border-dashed p-4 text-sm" data-slot="no-images">{{ t("admin.products.form.images.none") }}</p>
    <ul class="grid gap-3">
      <li v-for="(slot, index) in form.images" :key="slot.key" class="grid gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_auto]" data-slot="image-row" :aria-label="t('admin.products.form.images.imageN', { n: digits(index + 1) })">
        <AdminImageField
          purpose="product"
          :id-prefix="`product-image-${slot.key}`"
          :model-value="slot.value"
          @update:model-value="onValue(index, slot, $event)"
          @busy="setUploading(slot.key, $event)"
        />
        <div class="flex items-start gap-0.5 sm:flex-col">
          <Button type="button" variant="ghost" size="icon-sm" :disabled="!slot.value" :aria-pressed="isPrimary(slot)" :aria-label="isPrimary(slot) ? t('admin.products.form.images.primary') : t('admin.products.form.images.makePrimary')" @click="makePrimary(slot)">
            <IconStarFilled v-if="isPrimary(slot)" class="text-amber-500" aria-hidden="true" /><IconStar v-else aria-hidden="true" />
          </Button>
          <Button type="button" variant="ghost" size="icon-sm" :disabled="index === 0" :aria-label="t('admin.products.form.images.moveEarlier')" @click="move(index, -1)"><IconArrowUp aria-hidden="true" /></Button>
          <Button type="button" variant="ghost" size="icon-sm" :disabled="index === form.images.length - 1" :aria-label="t('admin.products.form.images.moveLater')" @click="move(index, 1)"><IconArrowDown aria-hidden="true" /></Button>
          <Button v-if="!slot.value" type="button" variant="ghost" size="icon-sm" :aria-label="t('admin.products.form.details.remove')" @click="removeAt(index)"><IconTrash aria-hidden="true" /></Button>
        </div>
      </li>
    </ul>
    <div v-if="canEdit('images')"><Button type="button" variant="outline" size="sm" :disabled="form.images.length >= MAX_IMAGES" @click="add">{{ t("admin.products.form.images.add") }}</Button></div>
  </fieldset>
</template>
