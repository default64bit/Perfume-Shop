<script setup lang="ts">
import { toast } from "vue-sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import AdminDateTimeInput from "~/components/admin/AdminDateTimeInput.vue";
import AdminImageField, { type ImageFieldValue } from "~/components/admin/AdminImageField.vue";
import { usePromotionMutations } from "~/composables/admin/useAdminPromotions";
import { cleanPriceInput } from "~/utils/product-form";
import type { AdminProductRow } from "~~/shared/schemas/admin-products";
import { PROMOTION_PERCENTAGE_MAX, PROMOTION_PERCENTAGE_MIN, PROMOTION_SUBTITLE_MAX, PROMOTION_TARGET_MAX, PROMOTION_TITLE_MAX, type PromotionTarget, type PromotionTargetKind } from "~~/shared/schemas/admin-promotions";
import { parseApiError, parseFieldErrors } from "~~/shared/utils/api-error-client";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";

// Creates one Promotion. Editing is a later ticket. The live count is asked 300 ms after the target
// changes and never saves.
const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{ saved: [] }>();

const KINDS = ["all", "perfume", "brand", "note", "occasion", "gender", "temperature"] as const;
type Choice = { id: string; fa: string; en: string; archived?: boolean };

const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const { create } = usePromotionMutations();
const pending = computed(() => create.isPending.value);
const request: (url: string, options?: Record<string, unknown>) => Promise<unknown> = $fetch as never;

const titleFa = ref("");
const titleEn = ref("");
const subtitleFa = ref("");
const subtitleEn = ref("");
const percentage = ref("");
const startsAt = ref("");
const endsAt = ref("");
const enabled = ref(true);
const showInMarquee = ref(false);
const showAsBanner = ref(false);
const image = ref<ImageFieldValue | null>(null);
const uploading = ref(false);
const targetKind = ref<PromotionTargetKind>("all");
const gender = ref<"women" | "men" | "both">("women");
const temperature = ref<"cold" | "warm">("cold");
const selected = ref<Choice[]>([]);
const query = ref("");
const options = ref<Choice[]>([]);
const matchCount = ref<number | null>(null);
const errors = ref<Record<string, string[]>>({});

const nameOf = (choice: { fa: string; en: string }) => (locale.value === "en" ? choice.en || choice.fa : choice.fa || choice.en);

watch(open, (isOpen) => {
  if (!isOpen) return;
  titleFa.value = "";
  titleEn.value = "";
  subtitleFa.value = "";
  subtitleEn.value = "";
  percentage.value = "";
  startsAt.value = new Date(Math.floor(Date.now() / 60_000) * 60_000).toISOString();
  endsAt.value = "";
  enabled.value = true;
  showInMarquee.value = false;
  showAsBanner.value = false;
  image.value = null;
  targetKind.value = "all";
  gender.value = "women";
  temperature.value = "cold";
  selected.value = [];
  query.value = "";
  options.value = [];
  matchCount.value = null;
  errors.value = {};
}, { immediate: true });

const number = (value: string) => toLocaleDigits(value, digits.value);
const clearError = (field: string) => (errors.value = { ...errors.value, [field]: [] });
const percentageDigits = (value: string | number) => {
  percentage.value = cleanPriceInput(String(value)).slice(0, 2);
  clearError("percentage");
};

function targetBody(): PromotionTarget | null {
  if (targetKind.value === "all") return { kind: "all" };
  if (targetKind.value === "gender") return { kind: "gender", value: gender.value };
  if (targetKind.value === "temperature") return { kind: "temperature", value: temperature.value };
  if (selected.value.length === 0 || selected.value.length > PROMOTION_TARGET_MAX) return null;
  return { kind: targetKind.value, ids: selected.value.map((choice) => choice.id) };
}

let matchTimer: ReturnType<typeof setTimeout> | undefined;
watch([targetKind, gender, temperature, selected], () => {
  clearTimeout(matchTimer);
  if (!open.value) return;
  const body = targetBody();
  if (!body) {
    matchCount.value = null;
    return;
  }
  matchTimer = setTimeout(async () => {
    try {
      const result = await request("/api/v1/admin/promotions/preview-matches", { method: "POST", body: { target: body } }) as { count: number };
      matchCount.value = result.count;
    } catch {
      matchCount.value = null;
    }
  }, 300);
}, { deep: true });

let searchTimer: ReturnType<typeof setTimeout> | undefined;
watch([query, targetKind], () => {
  clearTimeout(searchTimer);
  options.value = [];
  if (targetKind.value === "all" || targetKind.value === "gender" || targetKind.value === "temperature") return;
  searchTimer = setTimeout(() => void loadOptions(), 300);
});

async function loadOptions() {
  const q = query.value.trim();
  if (targetKind.value === "perfume") {
    const [published, archived] = await Promise.all([
      request("/api/v1/admin/products", { query: { q, status: "published", page: 1 } }) as Promise<{ items: AdminProductRow[] }>,
      request("/api/v1/admin/products", { query: { q, status: "archived", page: 1 } }) as Promise<{ items: AdminProductRow[] }>,
    ]);
    options.value = [...published.items, ...archived.items]
      .filter((row) => row.status !== "draft")
      .map((row) => ({ id: row.id, fa: row.name.fa ?? row.name.en ?? "", en: row.name.en ?? row.name.fa ?? "", archived: row.status === "archived" }));
    return;
  }
  const path = targetKind.value === "brand" ? "brands" : targetKind.value === "note" ? "scent-notes" : "occasions";
  const result = await request(`/api/v1/admin/options/${path}`, { query: { q, limit: 20 } }) as { items: { id: string; nameFa: string | null; nameEn: string }[] };
  options.value = result.items.map((row) => ({ id: row.id, fa: row.nameFa ?? row.nameEn, en: row.nameEn }));
}

function addChoice(choice: Choice) {
  if (selected.value.some((item) => item.id === choice.id) || selected.value.length >= PROMOTION_TARGET_MAX) return;
  selected.value = [...selected.value, choice];
  clearError("target");
}
function removeChoice(id: string) {
  selected.value = selected.value.filter((item) => item.id !== id);
}

function message(field: string): string {
  const codeName = errors.value[field]?.[0];
  if (!codeName) return "";
  const key = ((): string => {
    if (field === "startsAt" || field === "endsAt") return codeName === "window_order" ? "windowOrder" : "dateRequired";
    if (codeName === "too_long" && (field === "subtitleFa" || field === "subtitleEn")) return "subtitleLong";
    if (codeName === "too_long") return "titleLong";
    if (codeName === "subtitle_pair") return "subtitlePair";
    if (codeName === "too_many") return "tooMany";
    if (field === "percentage") return "percentageRange";
    if (field === "target") return "targetRequired";
    return "required";
  })();
  return t(`admin.promotions.errors.${key}`, { max: number(String(field.startsWith("subtitle") ? PROMOTION_SUBTITLE_MAX : field === "target" ? PROMOTION_TARGET_MAX : PROMOTION_TITLE_MAX)), low: number(String(PROMOTION_PERCENTAGE_MIN)), high: number(String(PROMOTION_PERCENTAGE_MAX)) });
}
const describedBy = (field: string) => (errors.value[field]?.length ? `promotion-${field}-error` : undefined);

function validate(): Record<string, string[]> {
  const found: Record<string, string[]> = {};
  if (!titleFa.value.trim()) found.titleFa = ["required"];
  else if (titleFa.value.trim().length > PROMOTION_TITLE_MAX) found.titleFa = ["too_long"];
  if (!titleEn.value.trim()) found.titleEn = ["required"];
  else if (titleEn.value.trim().length > PROMOTION_TITLE_MAX) found.titleEn = ["too_long"];
  const fa = subtitleFa.value.trim();
  const en = subtitleEn.value.trim();
  if (fa.length > PROMOTION_SUBTITLE_MAX) found.subtitleFa = ["too_long"];
  if (en.length > PROMOTION_SUBTITLE_MAX) found.subtitleEn = ["too_long"];
  if ((fa.length === 0) !== (en.length === 0)) found.subtitleEn = ["subtitle_pair"];
  const value = Number(percentage.value);
  if (!percentage.value) found.percentage = ["required"];
  else if (value < PROMOTION_PERCENTAGE_MIN || value > PROMOTION_PERCENTAGE_MAX) found.percentage = ["out_of_range"];
  if (!startsAt.value) found.startsAt = ["required"];
  if (!endsAt.value) found.endsAt = ["required"];
  else if (startsAt.value && new Date(endsAt.value).getTime() <= new Date(startsAt.value).getTime()) found.endsAt = ["window_order"];
  if (image.value && (!image.value.altFa.trim() || !image.value.altEn.trim())) {
    if (!image.value.altFa.trim()) found.imageAltFa = ["required"];
    if (!image.value.altEn.trim()) found.imageAltEn = ["required"];
  }
  if ((targetKind.value === "perfume" || targetKind.value === "brand" || targetKind.value === "note" || targetKind.value === "occasion") && selected.value.length === 0) found.target = ["required"];
  return found;
}

async function submit() {
  errors.value = validate();
  const target = targetBody();
  if (Object.keys(errors.value).length > 0 || !target) return;
  try {
    await create.mutateAsync({
      titleFa: titleFa.value.trim(),
      titleEn: titleEn.value.trim(),
      subtitleFa: subtitleFa.value.trim(),
      subtitleEn: subtitleEn.value.trim(),
      percentage: Number(percentage.value),
      startsAt: startsAt.value,
      endsAt: endsAt.value,
      enabled: enabled.value,
      showInMarquee: showInMarquee.value,
      showAsBanner: showAsBanner.value,
      target,
      ...(image.value ? { imageMediaObjectId: image.value.mediaObjectId, imageAltFa: image.value.altFa.trim(), imageAltEn: image.value.altEn.trim() } : {}),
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

        <div class="grid gap-4 sm:grid-cols-2">
          <div class="grid gap-1.5">
            <Label for="promotion-subtitle-fa">{{ t("admin.promotions.fields.subtitleFa") }}</Label>
            <Input id="promotion-subtitle-fa" v-model="subtitleFa" dir="rtl" autocomplete="off" :maxlength="PROMOTION_SUBTITLE_MAX" :aria-invalid="Boolean(errors.subtitleFa?.length)" :aria-describedby="describedBy('subtitleFa')" @update:model-value="clearError('subtitleFa')" />
            <p v-if="errors.subtitleFa?.length" id="promotion-subtitleFa-error" class="text-destructive text-sm" role="alert">{{ message("subtitleFa") }}</p>
          </div>
          <div class="grid gap-1.5">
            <Label for="promotion-subtitle-en">{{ t("admin.promotions.fields.subtitleEn") }}</Label>
            <Input id="promotion-subtitle-en" v-model="subtitleEn" dir="ltr" autocomplete="off" :maxlength="PROMOTION_SUBTITLE_MAX" :aria-invalid="Boolean(errors.subtitleEn?.length)" :aria-describedby="describedBy('subtitleEn')" @update:model-value="clearError('subtitleEn')" />
            <p v-if="errors.subtitleEn?.length" id="promotion-subtitleEn-error" class="text-destructive text-sm" role="alert">{{ message("subtitleEn") }}</p>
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

        <div class="grid gap-1.5">
          <Label for="promotion-target-kind">{{ t("admin.promotions.fields.target") }}</Label>
          <select id="promotion-target-kind" v-model="targetKind" class="border-input bg-background h-9 rounded-md border px-2 text-sm" @change="selected = []">
            <option v-for="kind in KINDS" :key="kind" :value="kind">{{ t(`admin.promotions.kinds.${kind}`) }}</option>
          </select>
          <p v-if="errors.target?.length" id="promotion-target-error" class="text-destructive text-sm" role="alert">{{ message("target") }}</p>
        </div>

        <div v-if="targetKind === 'gender'" class="grid gap-2" role="radiogroup" :aria-label="t('admin.promotions.fields.target')">
          <label v-for="value in (['women', 'men', 'both'] as const)" :key="value" class="flex items-center gap-2 text-sm">
            <input v-model="gender" type="radio" name="promotion-gender" :value="value">
            {{ t(`admin.promotions.target.gender.${value}`) }}
          </label>
        </div>
        <div v-else-if="targetKind === 'temperature'" class="grid gap-2" role="radiogroup" :aria-label="t('admin.promotions.fields.target')">
          <label v-for="value in (['cold', 'warm'] as const)" :key="value" class="flex items-center gap-2 text-sm">
            <input v-model="temperature" type="radio" name="promotion-temperature" :value="value">
            {{ t(`admin.promotions.target.temperature.${value}`) }}
          </label>
        </div>
        <div v-else-if="targetKind !== 'all'" class="grid gap-2">
          <Label for="promotion-target-search">{{ t("admin.promotions.dialog.perfumeSearch") }}</Label>
          <Input id="promotion-target-search" v-model="query" autocomplete="off" />
          <ul v-if="options.length" class="max-h-40 overflow-y-auto rounded-md border" data-slot="promotion-target-options">
            <li v-for="choice in options" :key="choice.id">
              <button type="button" class="hover:bg-muted flex w-full items-center justify-between gap-2 px-3 py-2 text-start text-sm" @click="addChoice(choice)">
                <span>{{ nameOf(choice) }}</span>
                <span v-if="choice.archived" class="text-muted-foreground text-xs">{{ t("admin.promotions.dialog.archived") }}</span>
              </button>
            </li>
          </ul>
          <ul v-if="selected.length" class="flex flex-wrap gap-2" data-slot="promotion-target-selected">
            <li v-for="choice in selected" :key="choice.id" class="bg-muted flex items-center gap-1 rounded-full px-2 py-1 text-sm">
              <span>{{ nameOf(choice) }}</span>
              <span v-if="choice.archived" class="text-muted-foreground text-xs">{{ t("admin.promotions.dialog.archived") }}</span>
              <button type="button" class="text-muted-foreground" :aria-label="t('admin.promotions.dialog.removeValue', { name: nameOf(choice) })" @click="removeChoice(choice.id)">×</button>
            </li>
          </ul>
        </div>

        <p v-if="matchCount !== null" data-slot="promotion-match" role="status" :class="matchCount === 0 ? 'text-destructive text-sm' : 'text-muted-foreground text-sm'">
          {{ matchCount === 0 ? t("admin.promotions.dialog.matchNone") : t("admin.promotions.dialog.matchCount", { count: number(String(matchCount)) }) }}
        </p>

        <AdminImageField v-model="image" purpose="promotion" id-prefix="promotion-image" :errors="{ altFa: errors.imageAltFa?.[0] ? message('imageAltFa') : undefined, altEn: errors.imageAltEn?.[0] ? message('imageAltEn') : undefined }" @busy="uploading = $event" />

        <div class="grid gap-3 sm:grid-cols-2" data-slot="promotion-switches">
          <div class="flex items-center justify-between gap-3 rounded-lg border p-3">
            <Label for="promotion-marquee">{{ t("admin.promotions.fields.showInMarquee") }}</Label>
            <Switch id="promotion-marquee" v-model="showInMarquee" />
          </div>
          <div class="flex items-center justify-between gap-3 rounded-lg border p-3">
            <Label for="promotion-banner">{{ t("admin.promotions.fields.showAsBanner") }}</Label>
            <Switch id="promotion-banner" v-model="showAsBanner" />
          </div>
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" :disabled="pending" @click="open = false">{{ t("admin.promotions.dialog.cancel") }}</Button>
          <Button type="submit" data-slot="promotion-create" :loading="pending" :disabled="uploading">{{ t("admin.promotions.dialog.create") }}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
