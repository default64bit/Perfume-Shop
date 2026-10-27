<script setup lang="ts">
import { toast } from "vue-sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import AdminDateTimeInput from "~/components/admin/AdminDateTimeInput.vue";
import { usePromotionMutations } from "~/composables/admin/useAdminPromotions";
import { cleanPriceInput } from "~/utils/product-form";
import { PROMOTION_PERCENTAGE_MAX, PROMOTION_PERCENTAGE_MIN, PROMOTION_TITLE_MAX } from "~~/shared/schemas/admin-promotions";
import { parseApiError, parseFieldErrors } from "~~/shared/utils/api-error-client";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";

// Creates one all-products Promotion. Editing is a later ticket.
const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{ saved: [] }>();

const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const { create } = usePromotionMutations();
const pending = computed(() => create.isPending.value);

const titleFa = ref("");
const titleEn = ref("");
const percentage = ref("");
const startsAt = ref("");
const endsAt = ref("");
const enabled = ref(true);
const errors = ref<Record<string, string[]>>({});

watch(open, (isOpen) => {
  if (!isOpen) return;
  titleFa.value = "";
  titleEn.value = "";
  percentage.value = "";
  startsAt.value = new Date(Math.floor(Date.now() / 60_000) * 60_000).toISOString();
  endsAt.value = "";
  enabled.value = true;
  errors.value = {};
}, { immediate: true });

const number = (value: string) => toLocaleDigits(value, digits.value);
const clearError = (field: string) => (errors.value = { ...errors.value, [field]: [] });
const percentageDigits = (value: string | number) => {
  percentage.value = cleanPriceInput(String(value)).slice(0, 2);
  clearError("percentage");
};

function message(field: string): string {
  const codeName = errors.value[field]?.[0];
  if (!codeName) return "";
  const key = ((): string => {
    if (field === "startsAt" || field === "endsAt") return codeName === "window_order" ? "windowOrder" : "dateRequired";
    if (codeName === "too_long") return "titleLong";
    if (field === "percentage") return "percentageRange";
    return "required";
  })();
  return t(`admin.promotions.errors.${key}`, { max: number(String(PROMOTION_TITLE_MAX)), low: number(String(PROMOTION_PERCENTAGE_MIN)), high: number(String(PROMOTION_PERCENTAGE_MAX)) });
}
const describedBy = (field: string) => (errors.value[field]?.length ? `promotion-${field}-error` : undefined);

function validate(): Record<string, string[]> {
  const found: Record<string, string[]> = {};
  if (!titleFa.value.trim()) found.titleFa = ["required"];
  else if (titleFa.value.trim().length > PROMOTION_TITLE_MAX) found.titleFa = ["too_long"];
  if (!titleEn.value.trim()) found.titleEn = ["required"];
  else if (titleEn.value.trim().length > PROMOTION_TITLE_MAX) found.titleEn = ["too_long"];
  const value = Number(percentage.value);
  if (!percentage.value) found.percentage = ["required"];
  else if (value < PROMOTION_PERCENTAGE_MIN || value > PROMOTION_PERCENTAGE_MAX) found.percentage = ["out_of_range"];
  if (!startsAt.value) found.startsAt = ["required"];
  if (!endsAt.value) found.endsAt = ["required"];
  else if (startsAt.value && new Date(endsAt.value).getTime() <= new Date(startsAt.value).getTime()) found.endsAt = ["window_order"];
  return found;
}

async function submit() {
  errors.value = validate();
  if (Object.keys(errors.value).length > 0) return;
  try {
    await create.mutateAsync({
      titleFa: titleFa.value.trim(),
      titleEn: titleEn.value.trim(),
      percentage: Number(percentage.value),
      startsAt: startsAt.value,
      endsAt: endsAt.value,
      enabled: enabled.value,
    });
    toast.success(t("admin.promotions.toast.created"));
    open.value = false;
    emit("saved");
  } catch (error) {
    const parsed = parseApiError(error);
    const fieldErrors = parseFieldErrors(error);
    if (Object.keys(fieldErrors).length > 0) errors.value = fieldErrors;
    else if (parsed.status !== 401 && parsed.status !== 403) toast.error(t("admin.promotions.toast.saveFailed"));
  }
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="max-h-[90dvh] overflow-y-auto sm:max-w-2xl" data-slot="promotion-dialog">
      <DialogHeader>
        <DialogTitle>{{ t("admin.promotions.dialog.createTitle") }}</DialogTitle>
        <DialogDescription>{{ t("admin.promotions.dialog.createDescription") }}</DialogDescription>
      </DialogHeader>
      <form class="grid gap-4" novalidate @submit.prevent="submit">
        <div class="grid gap-4 sm:grid-cols-2">
          <div class="grid gap-1.5">
            <Label for="promotion-title-fa">{{ t("admin.promotions.fields.titleFa") }}</Label>
            <Input id="promotion-title-fa" v-model="titleFa" dir="rtl" autocomplete="off" :maxlength="PROMOTION_TITLE_MAX" :aria-invalid="Boolean(errors.titleFa?.length)" :aria-describedby="describedBy('titleFa')" @update:model-value="clearError('titleFa')" />
            <p v-if="errors.titleFa?.length" id="promotion-titleFa-error" class="text-destructive text-sm" role="alert">{{ message("titleFa") }}</p>
          </div>
          <div class="grid gap-1.5">
            <Label for="promotion-title-en">{{ t("admin.promotions.fields.titleEn") }}</Label>
            <Input id="promotion-title-en" v-model="titleEn" dir="ltr" autocomplete="off" :maxlength="PROMOTION_TITLE_MAX" :aria-invalid="Boolean(errors.titleEn?.length)" :aria-describedby="describedBy('titleEn')" @update:model-value="clearError('titleEn')" />
            <p v-if="errors.titleEn?.length" id="promotion-titleEn-error" class="text-destructive text-sm" role="alert">{{ message("titleEn") }}</p>
          </div>
        </div>

        <div class="grid gap-4 sm:grid-cols-2 sm:items-end">
          <div class="grid gap-1.5">
            <Label for="promotion-percentage">{{ t("admin.promotions.fields.percentage") }}</Label>
            <InputGroup>
              <input
                id="promotion-percentage"
                data-slot="input-group-control"
                type="text"
                inputmode="numeric"
                dir="ltr"
                autocomplete="off"
                :value="number(percentage)"
                :aria-invalid="Boolean(errors.percentage?.length)"
                :aria-describedby="describedBy('percentage')"
                class="h-9 w-full min-w-0 flex-1 border-0 bg-transparent px-2.5 py-1 text-base outline-none md:text-sm"
                @input="percentageDigits(($event.target as HTMLInputElement).value)"
              >
              <InputGroupAddon align="inline-end">%</InputGroupAddon>
            </InputGroup>
            <p v-if="errors.percentage?.length" id="promotion-percentage-error" class="text-destructive text-sm" role="alert">{{ message("percentage") }}</p>
          </div>
          <div class="flex items-center justify-between gap-3 rounded-lg border p-3">
            <Label for="promotion-enabled">{{ t("admin.promotions.fields.enabled") }}</Label>
            <Switch id="promotion-enabled" v-model="enabled" />
          </div>
        </div>

        <div class="grid gap-4 sm:grid-cols-2">
          <div class="grid gap-1.5">
            <Label as="span">{{ t("admin.promotions.fields.startsAt") }}</Label>
            <AdminDateTimeInput v-model="startsAt" :label="t('admin.promotions.fields.startsAt')" :date-label="t('admin.promotions.fields.startDate')" :time-label="t('admin.promotions.fields.startTime')" :invalid="Boolean(errors.startsAt?.length)" @update:model-value="clearError('startsAt')" />
            <p v-if="errors.startsAt?.length" id="promotion-startsAt-error" class="text-destructive text-sm" role="alert">{{ message("startsAt") }}</p>
          </div>
          <div class="grid gap-1.5">
            <Label as="span">{{ t("admin.promotions.fields.endsAt") }}</Label>
            <AdminDateTimeInput v-model="endsAt" :label="t('admin.promotions.fields.endsAt')" :date-label="t('admin.promotions.fields.endDate')" :time-label="t('admin.promotions.fields.endTime')" :invalid="Boolean(errors.endsAt?.length)" @update:model-value="clearError('endsAt')" />
            <p v-if="errors.endsAt?.length" id="promotion-endsAt-error" class="text-destructive text-sm" role="alert">{{ message("endsAt") }}</p>
          </div>
        </div>
        <p class="text-muted-foreground -mt-2 text-xs">{{ t("admin.promotions.dialog.windowHint") }}</p>

        <DialogFooter>
          <Button type="button" variant="outline" :disabled="pending" @click="open = false">{{ t("admin.promotions.dialog.cancel") }}</Button>
          <Button type="submit" data-slot="promotion-create" :loading="pending">{{ t("admin.promotions.dialog.create") }}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
