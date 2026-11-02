<script setup lang="ts">
import { toast } from "vue-sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import AdminImageField, { type ImageFieldValue } from "~/components/admin/AdminImageField.vue";
import { useBrandMutations } from "~/composables/admin/useAdminBrands";
import type { AdminBrandRow } from "~~/shared/schemas/admin-brands";
import { parseApiError, parseFieldErrors } from "~~/shared/utils/api-error-client";

// One self-contained dialog for creating and editing a brand (admin-taxonomy spec). It owns its
// mutation and only reports back: the brands list, the setup checklist and the product form's brand
// picker all mount it and react to `created` / `updated`.
const props = defineProps<{ brand?: AdminBrandRow | null }>();
const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{ created: [brand: AdminBrandRow]; updated: [brand: AdminBrandRow] }>();

const { t } = useI18n();
const { create, update } = useBrandMutations();
const nameEn = ref("");
const nameFa = ref("");
const image = ref<ImageFieldValue | null>(null);
const imageBusy = ref(false);
const errors = ref<Record<string, string[]>>({});
const pending = computed(() => create.isPending.value || update.isPending.value || imageBusy.value);
const editing = computed(() => Boolean(props.brand));

// Each opening starts from the brand being edited (or empty) with no leftover errors.
watch(open, (isOpen) => {
  if (!isOpen) return;
  nameEn.value = props.brand?.nameEn ?? "";
  nameFa.value = props.brand?.nameFa ?? "";
  const current = props.brand?.image;
  image.value = current ? { mediaObjectId: current.mediaObjectId, altFa: current.altFa, altEn: current.altEn, previewUrl: current.url, width: current.width, height: current.height } : null;
  errors.value = {};
}, { immediate: true });

// Server message codes to translation keys; anything else reads as a generic invalid value.
const MESSAGE_KEYS: Record<string, string> = { required: "required", too_long: "tooLong", duplicate_name: "duplicateName" };
const message = (field: string) => {
  const code = errors.value[field]?.[0];
  return code ? t(`admin.brands.errors.${MESSAGE_KEYS[code] ?? "invalid"}`) : "";
};
const altMessage = (field: string) => {
  const code = errors.value[field]?.[0];
  return code ? t(`admin.media.errors.${MESSAGE_KEYS[code] ?? "invalid"}`) : undefined;
};

async function submit() {
  errors.value = {};
  if (!nameEn.value.trim()) {
    errors.value = { nameEn: ["required"] };
    return;
  }
  if (image.value && (!image.value.altFa.trim() || !image.value.altEn.trim())) {
    errors.value = { ...(image.value.altFa.trim() ? {} : { imageAltFa: ["required"] }), ...(image.value.altEn.trim() ? {} : { imageAltEn: ["required"] }) };
    return;
  }
  // The image part is explicit: set (id and alt texts), removed (`null`), or left out when there was none and none was chosen.
  const imagePart = image.value
    ? { imageMediaObjectId: image.value.mediaObjectId, imageAltFa: image.value.altFa, imageAltEn: image.value.altEn }
    : props.brand?.image
      ? { imageMediaObjectId: null }
      : {};
  const input = { nameEn: nameEn.value, nameFa: nameFa.value, ...imagePart };
  try {
    if (props.brand) {
      const brand = await update.mutateAsync({ id: props.brand.id, input });
      toast.success(t("admin.brands.toast.updated"));
      open.value = false;
      emit("updated", brand);
    } else {
      const brand = await create.mutateAsync(input);
      toast.success(t("admin.brands.toast.created"));
      open.value = false;
      emit("created", brand);
    }
  } catch (error) {
    const fieldErrors = parseFieldErrors(error);
    const parsed = parseApiError(error);
    if (Object.keys(fieldErrors).length > 0) errors.value = fieldErrors;
    else if (parsed.code === "media_invalid") {
      image.value = null; // the staged upload is gone or not ours: pick the file again
      toast.error(t("admin.media.errors.mediaInvalid"));
    } else if (parsed.status !== 401 && parsed.status !== 403) toast.error(t("admin.brands.toast.saveFailed"));
  }
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{{ editing ? t("admin.brands.dialog.editTitle") : t("admin.brands.dialog.createTitle") }}</DialogTitle>
      </DialogHeader>
      <form class="grid gap-4" novalidate @submit.prevent="submit">
        <div class="grid gap-1.5">
          <Label for="brand-name-en">{{ t("admin.brands.dialog.nameEn") }}</Label>
          <Input id="brand-name-en" v-model="nameEn" dir="ltr" autocomplete="off" :aria-invalid="Boolean(errors.nameEn)" :aria-describedby="errors.nameEn ? 'brand-name-en-error' : undefined" />
          <p v-if="errors.nameEn" id="brand-name-en-error" class="text-destructive text-sm" role="alert">{{ message("nameEn") }}</p>
        </div>
        <div class="grid gap-1.5">
          <Label for="brand-name-fa">{{ t("admin.brands.dialog.nameFa") }}</Label>
          <Input id="brand-name-fa" v-model="nameFa" dir="rtl" autocomplete="off" :aria-invalid="Boolean(errors.nameFa)" :aria-describedby="errors.nameFa ? 'brand-name-fa-error' : undefined" />
          <p v-if="errors.nameFa" id="brand-name-fa-error" class="text-destructive text-sm" role="alert">{{ message("nameFa") }}</p>
        </div>
        <AdminImageField
          v-model="image"
          purpose="brand"
          id-prefix="brand-image"
          :errors="{ altFa: altMessage('imageAltFa'), altEn: altMessage('imageAltEn') }"
          @busy="imageBusy = $event"
        />
        <DialogFooter>
          <Button type="button" variant="outline" @click="open = false">{{ t("admin.brands.dialog.cancel") }}</Button>
          <Button type="submit" :disabled="pending">{{ editing ? t("admin.brands.dialog.save") : t("admin.brands.dialog.create") }}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
