<script setup lang="ts">
import { toast } from "vue-sonner";
import { IconCheck, IconPhoto, IconPlus, IconX } from "@tabler/icons-vue";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Card, CardContent } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import AdminSearchInput from "~/components/admin/AdminSearchInput.vue";
import AdminDateTimeInput from "~/components/admin/AdminDateTimeInput.vue";
import AdminImageField, {
  type ImageFieldValue,
} from "~/components/admin/AdminImageField.vue";
import { usePromotionMutations } from "~/composables/admin/useAdminPromotions";
import { cleanPriceInput } from "~/utils/product-form";
import type { AdminProductRow } from "~~/shared/schemas/admin-products";
import {
  type AdminPromotionDetail,
  PROMOTION_PERCENTAGE_MAX,
  PROMOTION_PERCENTAGE_MIN,
  PROMOTION_SUBTITLE_MAX,
  PROMOTION_TARGET_MAX,
  PROMOTION_TITLE_MAX,
  type PromotionTarget,
  type PromotionTargetKind,
} from "~~/shared/schemas/admin-promotions";
import {
  parseApiError,
  parseFieldErrors,
} from "~~/shared/utils/api-error-client";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";

// Creates one Promotion, or edits the one it is given. An edit sends the update timestamp it opened with;
// a mismatch closes the dialog and says the copy is stale (`stale`, so the page refetches). The live count
// is asked 300 ms after the target changes and never saves.
const props = defineProps<{ promotion?: AdminPromotionDetail | null }>();
const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{ saved: []; stale: [] }>();
const editing = computed(() => Boolean(props.promotion));

const KINDS = [
  "all",
  "perfume",
  "brand",
  "note",
  "occasion",
  "gender",
  "temperature",
] as const;
type Choice = {
  id: string;
  fa: string;
  en: string;
  archived?: boolean;
  imageUrl?: string | null;
};

const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const { create, save } = usePromotionMutations();
const pending = computed(() => create.isPending.value || save.isPending.value);
const request: (
  url: string,
  options?: Record<string, unknown>,
) => Promise<unknown> = $fetch as never;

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

const nameOf = (choice: { fa: string; en: string }) =>
  locale.value === "en" ? choice.en || choice.fa : choice.fa || choice.en;

watch(
  open,
  (isOpen) => {
    if (!isOpen) return;
    const current = props.promotion;
    titleFa.value = current?.title.fa ?? "";
    titleEn.value = current?.title.en ?? "";
    subtitleFa.value = current?.subtitle.fa ?? "";
    subtitleEn.value = current?.subtitle.en ?? "";
    percentage.value = current ? String(current.percentage) : "";
    startsAt.value =
      current?.startsAt ??
      new Date(Math.floor(Date.now() / 60_000) * 60_000).toISOString();
    endsAt.value = current?.endsAt ?? "";
    enabled.value = current?.enabled ?? true;
    showInMarquee.value = current?.showInMarquee ?? false;
    showAsBanner.value = current?.showAsBanner ?? false;
    image.value = current?.image
      ? {
          mediaObjectId: current.image.mediaObjectId,
          altFa: current.image.altFa,
          altEn: current.image.altEn,
          previewUrl: current.image.url,
          width: current.image.width,
          height: current.image.height,
        }
      : null;
    targetKind.value = current?.target.kind ?? "all";
    gender.value =
      current?.target.kind === "gender"
        ? (current.target.value as "women" | "men" | "both")
        : "women";
    temperature.value =
      current?.target.kind === "temperature"
        ? (current.target.value as "cold" | "warm")
        : "cold";
    selected.value = current ? current.choices.map((choice) => ({ ...choice })) : [];
    query.value = "";
    options.value = [];
    matchCount.value = null;
    errors.value = {};
  },
  { immediate: true },
);

const number = (value: string) => toLocaleDigits(value, digits.value);
const clearError = (field: string) =>
  (errors.value = { ...errors.value, [field]: [] });
const percentageDigits = (value: string | number) => {
  percentage.value = cleanPriceInput(String(value)).slice(0, 2);
  clearError("percentage");
};

function targetBody(): PromotionTarget | null {
  if (targetKind.value === "all") return { kind: "all" };
  if (targetKind.value === "gender")
    return { kind: "gender", value: gender.value };
  if (targetKind.value === "temperature")
    return { kind: "temperature", value: temperature.value };
  if (
    selected.value.length === 0 ||
    selected.value.length > PROMOTION_TARGET_MAX
  )
    return null;
  return {
    kind: targetKind.value,
    ids: selected.value.map((choice) => choice.id),
  };
}

let matchTimer: ReturnType<typeof setTimeout> | undefined;
watch(
  [targetKind, gender, temperature, selected],
  () => {
    clearTimeout(matchTimer);
    if (!open.value) return;
    const body = targetBody();
    if (!body) {
      matchCount.value = null;
      return;
    }
    matchTimer = setTimeout(async () => {
      try {
        const result = (await request(
          "/api/v1/admin/promotions/preview-matches",
          { method: "POST", body: { target: body } },
        )) as { count: number };
        matchCount.value = result.count;
      } catch {
        matchCount.value = null;
      }
    }, 300);
  },
  { deep: true },
);

let searchTimer: ReturnType<typeof setTimeout> | undefined;
watch([query, targetKind], () => {
  clearTimeout(searchTimer);
  options.value = [];
  if (
    targetKind.value === "all" ||
    targetKind.value === "gender" ||
    targetKind.value === "temperature"
  )
    return;
  searchTimer = setTimeout(() => void loadOptions(), 300);
});

async function loadOptions() {
  const q = query.value.trim();
  if (targetKind.value === "perfume") {
    const [published, archived] = await Promise.all([
      request("/api/v1/admin/products", {
        query: { q, status: "published", page: 1 },
      }) as Promise<{ items: AdminProductRow[] }>,
      request("/api/v1/admin/products", {
        query: { q, status: "archived", page: 1 },
      }) as Promise<{ items: AdminProductRow[] }>,
    ]);
    options.value = [...published.items, ...archived.items]
      .filter((row) => row.status !== "draft")
      .map((row) => ({
        id: row.id,
        fa: row.name.fa ?? row.name.en ?? "",
        en: row.name.en ?? row.name.fa ?? "",
        archived: row.status === "archived",
        imageUrl: row.primaryImage?.url ?? null,
      }));
    return;
  }
  const path =
    targetKind.value === "brand"
      ? "brands"
      : targetKind.value === "note"
        ? "scent-notes"
        : "occasions";
  const result = (await request(`/api/v1/admin/options/${path}`, {
    query: { q, limit: 20 },
  })) as {
    items: {
      id: string;
      nameFa: string | null;
      nameEn: string;
      imageUrl?: string | null;
    }[];
  };
  options.value = result.items.map((row) => ({
    id: row.id,
    fa: row.nameFa ?? row.nameEn,
    en: row.nameEn,
    imageUrl: row.imageUrl ?? null,
  }));
}

function pickKind(kind: string) {
  targetKind.value = kind as PromotionTargetKind;
  selected.value = [];
}

function addChoice(choice: Choice) {
  if (
    selected.value.some((item) => item.id === choice.id) ||
    selected.value.length >= PROMOTION_TARGET_MAX
  )
    return;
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
    if (field === "startsAt" || field === "endsAt")
      return codeName === "window_order" ? "windowOrder" : "dateRequired";
    if (
      codeName === "too_long" &&
      (field === "subtitleFa" || field === "subtitleEn")
    )
      return "subtitleLong";
    if (codeName === "too_long") return "titleLong";
    if (codeName === "subtitle_pair") return "subtitlePair";
    if (codeName === "too_many") return "tooMany";
    if (field === "percentage") return "percentageRange";
    if (field === "target") return "targetRequired";
    return "required";
  })();
  return t(`admin.promotions.errors.${key}`, {
    max: number(
      String(
        field.startsWith("subtitle")
          ? PROMOTION_SUBTITLE_MAX
          : field === "target"
            ? PROMOTION_TARGET_MAX
            : PROMOTION_TITLE_MAX,
      ),
    ),
    low: number(String(PROMOTION_PERCENTAGE_MIN)),
    high: number(String(PROMOTION_PERCENTAGE_MAX)),
  });
}
const describedBy = (field: string) =>
  errors.value[field]?.length ? `promotion-${field}-error` : undefined;

function validate(): Record<string, string[]> {
  const found: Record<string, string[]> = {};
  if (!titleFa.value.trim()) found.titleFa = ["required"];
  else if (titleFa.value.trim().length > PROMOTION_TITLE_MAX)
    found.titleFa = ["too_long"];
  if (!titleEn.value.trim()) found.titleEn = ["required"];
  else if (titleEn.value.trim().length > PROMOTION_TITLE_MAX)
    found.titleEn = ["too_long"];
  const fa = subtitleFa.value.trim();
  const en = subtitleEn.value.trim();
  if (fa.length > PROMOTION_SUBTITLE_MAX) found.subtitleFa = ["too_long"];
  if (en.length > PROMOTION_SUBTITLE_MAX) found.subtitleEn = ["too_long"];
  if ((fa.length === 0) !== (en.length === 0))
    found.subtitleEn = ["subtitle_pair"];
  const value = Number(percentage.value);
  if (!percentage.value) found.percentage = ["required"];
  else if (value < PROMOTION_PERCENTAGE_MIN || value > PROMOTION_PERCENTAGE_MAX)
    found.percentage = ["out_of_range"];
  if (!startsAt.value) found.startsAt = ["required"];
  if (!endsAt.value) found.endsAt = ["required"];
  else if (
    startsAt.value &&
    new Date(endsAt.value).getTime() <= new Date(startsAt.value).getTime()
  )
    found.endsAt = ["window_order"];
  if (image.value && (!image.value.altFa.trim() || !image.value.altEn.trim())) {
    if (!image.value.altFa.trim()) found.imageAltFa = ["required"];
    if (!image.value.altEn.trim()) found.imageAltEn = ["required"];
  }
  if (
    (targetKind.value === "perfume" ||
      targetKind.value === "brand" ||
      targetKind.value === "note" ||
      targetKind.value === "occasion") &&
    selected.value.length === 0
  )
    found.target = ["required"];
  return found;
}

async function submit() {
  errors.value = validate();
  const target = targetBody();
  if (Object.keys(errors.value).length > 0 || !target) return;
  const body = {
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
    // The image part is explicit on an edit: set (id and alt texts), removed (`null`), or left out when there was none and none was chosen.
    ...(image.value
      ? {
          imageMediaObjectId: image.value.mediaObjectId,
          imageAltFa: image.value.altFa.trim(),
          imageAltEn: image.value.altEn.trim(),
        }
      : props.promotion?.image
        ? { imageMediaObjectId: null }
        : {}),
  };
  try {
    if (props.promotion)
      await save.mutateAsync({
        id: props.promotion.id,
        body: { ...body, expectedUpdatedAt: props.promotion.updatedAt },
      });
    else await create.mutateAsync(body);
    toast.success(t(editing.value ? "admin.promotions.toast.saved" : "admin.promotions.toast.created"));
    open.value = false;
    emit("saved");
  } catch (error) {
    const parsed = parseApiError(error);
    const fieldErrors = parseFieldErrors(error);
    if (parsed.code === "stale_version") {
      toast.error(t("admin.promotions.toast.stale"));
      open.value = false;
      emit("stale");
    } else if (Object.keys(fieldErrors).length > 0) errors.value = fieldErrors;
    else if (parsed.status !== 401 && parsed.status !== 403)
      toast.error(t("admin.promotions.toast.saveFailed"));
  }
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent
      class="max-h-[90dvh] overflow-y-auto sm:max-w-2xl"
      data-slot="promotion-dialog"
    >
      <DialogHeader>
        <DialogTitle>{{
          editing
            ? t("admin.promotions.dialog.editTitle")
            : t("admin.promotions.dialog.createTitle")
        }}</DialogTitle>
        <DialogDescription>{{
          editing
            ? t("admin.promotions.dialog.editDescription")
            : t("admin.promotions.dialog.createDescription")
        }}</DialogDescription>
      </DialogHeader>
      <form class="grid gap-4" novalidate @submit.prevent="submit">
        <Card class="gap-3 py-4" data-slot="promotion-status">
          <CardContent class="px-4">
            <div class="flex items-center justify-between gap-3">
              <div class="grid gap-0.5">
                <Label for="promotion-enabled">{{
                  t("admin.promotions.fields.enabled")
                }}</Label>
                <p
                  id="promotion-enabled-hint"
                  class="text-muted-foreground text-xs"
                >
                  {{ t("admin.promotions.dialog.enabledHint") }}
                </p>
              </div>
              <Switch
                id="promotion-enabled"
                v-model="enabled"
                aria-describedby="promotion-enabled-hint"
              />
            </div>
          </CardContent>
        </Card>

        <div class="grid gap-4 sm:grid-cols-2">
          <div class="grid gap-1.5">
            <Label for="promotion-title-fa">{{
              t("admin.promotions.fields.titleFa")
            }}</Label>
            <Input
              id="promotion-title-fa"
              v-model="titleFa"
              dir="rtl"
              autocomplete="off"
              :maxlength="PROMOTION_TITLE_MAX"
              :aria-invalid="Boolean(errors.titleFa?.length)"
              :aria-describedby="describedBy('titleFa')"
              @update:model-value="clearError('titleFa')"
            />
            <p
              v-if="errors.titleFa?.length"
              id="promotion-titleFa-error"
              class="text-destructive text-sm"
              role="alert"
            >
              {{ message("titleFa") }}
            </p>
          </div>
          <div class="grid gap-1.5">
            <Label for="promotion-title-en">{{
              t("admin.promotions.fields.titleEn")
            }}</Label>
            <Input
              id="promotion-title-en"
              v-model="titleEn"
              dir="ltr"
              autocomplete="off"
              :maxlength="PROMOTION_TITLE_MAX"
              :aria-invalid="Boolean(errors.titleEn?.length)"
              :aria-describedby="describedBy('titleEn')"
              @update:model-value="clearError('titleEn')"
            />
            <p
              v-if="errors.titleEn?.length"
              id="promotion-titleEn-error"
              class="text-destructive text-sm"
              role="alert"
            >
              {{ message("titleEn") }}
            </p>
          </div>
        </div>

        <div class="grid gap-4 sm:grid-cols-2">
          <div class="grid gap-1.5">
            <Label for="promotion-subtitle-fa">{{
              t("admin.promotions.fields.subtitleFa")
            }}</Label>
            <Input
              id="promotion-subtitle-fa"
              v-model="subtitleFa"
              dir="rtl"
              autocomplete="off"
              :maxlength="PROMOTION_SUBTITLE_MAX"
              :aria-invalid="Boolean(errors.subtitleFa?.length)"
              :aria-describedby="describedBy('subtitleFa')"
              @update:model-value="clearError('subtitleFa')"
            />
            <p
              v-if="errors.subtitleFa?.length"
              id="promotion-subtitleFa-error"
              class="text-destructive text-sm"
              role="alert"
            >
              {{ message("subtitleFa") }}
            </p>
          </div>
          <div class="grid gap-1.5">
            <Label for="promotion-subtitle-en">{{
              t("admin.promotions.fields.subtitleEn")
            }}</Label>
            <Input
              id="promotion-subtitle-en"
              v-model="subtitleEn"
              dir="ltr"
              autocomplete="off"
              :maxlength="PROMOTION_SUBTITLE_MAX"
              :aria-invalid="Boolean(errors.subtitleEn?.length)"
              :aria-describedby="describedBy('subtitleEn')"
              @update:model-value="clearError('subtitleEn')"
            />
            <p
              v-if="errors.subtitleEn?.length"
              id="promotion-subtitleEn-error"
              class="text-destructive text-sm"
              role="alert"
            >
              {{ message("subtitleEn") }}
            </p>
          </div>
        </div>

        <div class="grid gap-4">
          <div class="grid gap-1.5">
            <Label for="promotion-percentage">{{
              t("admin.promotions.fields.percentage")
            }}</Label>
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
                @input="
                  percentageDigits(($event.target as HTMLInputElement).value)
                "
              />
              <InputGroupAddon align="inline-end">%</InputGroupAddon>
            </InputGroup>
            <p
              v-if="errors.percentage?.length"
              id="promotion-percentage-error"
              class="text-destructive text-sm"
              role="alert"
            >
              {{ message("percentage") }}
            </p>
          </div>
        </div>

        <div class="grid gap-4 sm:grid-cols-2">
          <div class="grid gap-1.5">
            <Label as="span">{{ t("admin.promotions.fields.startsAt") }}</Label>
            <AdminDateTimeInput
              v-model="startsAt"
              :label="t('admin.promotions.fields.startsAt')"
              :date-label="t('admin.promotions.fields.startDate')"
              :time-label="t('admin.promotions.fields.startTime')"
              :invalid="Boolean(errors.startsAt?.length)"
              @update:model-value="clearError('startsAt')"
            />
            <p
              v-if="errors.startsAt?.length"
              id="promotion-startsAt-error"
              class="text-destructive text-sm"
              role="alert"
            >
              {{ message("startsAt") }}
            </p>
          </div>
          <div class="grid gap-1.5">
            <Label as="span">{{ t("admin.promotions.fields.endsAt") }}</Label>
            <AdminDateTimeInput
              v-model="endsAt"
              :label="t('admin.promotions.fields.endsAt')"
              :date-label="t('admin.promotions.fields.endDate')"
              :time-label="t('admin.promotions.fields.endTime')"
              :invalid="Boolean(errors.endsAt?.length)"
              @update:model-value="clearError('endsAt')"
            />
            <p
              v-if="errors.endsAt?.length"
              id="promotion-endsAt-error"
              class="text-destructive text-sm"
              role="alert"
            >
              {{ message("endsAt") }}
            </p>
          </div>
        </div>
        <p class="text-muted-foreground -mt-2 text-xs">
          {{ t("admin.promotions.dialog.windowHint") }}
        </p>

        <Card class="gap-3 py-4" data-slot="promotion-target">
          <!-- <CardHeader class="px-4">
            <CardDescription>{{ t("admin.promotions.dialog.appliesToDescription") }}</CardDescription>
          </CardHeader> -->
          <CardContent class="grid gap-3 px-4">
            <div class="grid min-w-0 gap-1.5">
              <Tabs
                class="min-w-0"
                :model-value="targetKind"
                @update:model-value="pickKind(String($event))"
              >
                <TabsList
                  class="h-auto w-full flex-wrap justify-start gap-0.5"
                  :aria-label="t('admin.promotions.fields.target')"
                  data-slot="promotion-target-kind"
                >
                  <TabsTrigger
                    v-for="kind in KINDS"
                    :key="kind"
                    :value="kind"
                    class="h-9 flex-auto px-3"
                    >{{ t(`admin.promotions.kinds.${kind}`) }}</TabsTrigger
                  >
                </TabsList>
              </Tabs>
              <p
                v-if="errors.target?.length"
                id="promotion-target-error"
                class="text-destructive text-sm"
                role="alert"
              >
                {{ message("target") }}
              </p>
            </div>

            <div
              v-if="targetKind === 'gender'"
              class="grid gap-2"
              role="radiogroup"
              :aria-label="t('admin.promotions.fields.target')"
            >
              <label
                v-for="value in ['women', 'men', 'both'] as const"
                :key="value"
                class="flex items-center gap-2 text-sm"
              >
                <input
                  v-model="gender"
                  type="radio"
                  name="promotion-gender"
                  :value="value"
                />
                {{ t(`admin.promotions.target.gender.${value}`) }}
              </label>
            </div>
            <div
              v-else-if="targetKind === 'temperature'"
              class="grid gap-2"
              role="radiogroup"
              :aria-label="t('admin.promotions.fields.target')"
            >
              <label
                v-for="value in ['cold', 'warm'] as const"
                :key="value"
                class="flex items-center gap-2 text-sm"
              >
                <input
                  v-model="temperature"
                  type="radio"
                  name="promotion-temperature"
                  :value="value"
                />
                {{ t(`admin.promotions.target.temperature.${value}`) }}
              </label>
            </div>
            <div v-else-if="targetKind !== 'all'" class="grid gap-3">
              <AdminSearchInput
                id="promotion-target-search"
                v-model="query"
                autocomplete="off"
                :aria-label="t('admin.promotions.dialog.perfumeSearch')"
                :placeholder="t('admin.promotions.dialog.searchPlaceholder')"
              />

              <ul
                v-if="selected.length"
                class="grid gap-1.5"
                data-slot="promotion-target-selected"
                :aria-label="
                  t('admin.promotions.dialog.selectedLabel', {
                    count: number(String(selected.length)),
                  })
                "
              >
                <li
                  v-for="choice in selected"
                  :key="choice.id"
                  class="bg-primary/5 border-primary/30 flex items-center gap-3 rounded-lg border p-2"
                >
                  <span
                    class="bg-muted text-muted-foreground flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md"
                  >
                    <img
                      v-if="choice.imageUrl"
                      :src="choice.imageUrl"
                      alt=""
                      class="size-full object-cover"
                    />
                    <IconPhoto v-else class="size-5" aria-hidden="true" />
                  </span>
                  <span class="min-w-0 flex-1 truncate text-sm font-medium">{{
                    nameOf(choice)
                  }}</span>
                  <span
                    v-if="choice.archived"
                    class="text-muted-foreground text-xs"
                    >{{ t("admin.promotions.dialog.archived") }}</span
                  >
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    :aria-label="
                      t('admin.promotions.dialog.removeValue', {
                        name: nameOf(choice),
                      })
                    "
                    @click="removeChoice(choice.id)"
                  >
                    <IconX class="size-4" aria-hidden="true" />
                  </Button>
                </li>
              </ul>

              <ul
                v-if="options.length"
                class="divide-y max-h-64 overflow-y-auto rounded-lg border"
                data-slot="promotion-target-options"
                :aria-label="t('admin.promotions.dialog.resultsLabel')"
              >
                <li v-for="choice in options" :key="choice.id">
                  <button
                    type="button"
                    class="hover:bg-muted focus-visible:bg-muted flex w-full items-center gap-3 p-2 text-start transition-colors disabled:cursor-default disabled:opacity-60 disabled:hover:bg-transparent"
                    :disabled="selected.some((item) => item.id === choice.id)"
                    @click="addChoice(choice)"
                  >
                    <span
                      class="bg-muted text-muted-foreground flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md"
                    >
                      <img
                        v-if="choice.imageUrl"
                        :src="choice.imageUrl"
                        alt=""
                        class="size-full object-cover"
                        loading="lazy"
                      />
                      <IconPhoto v-else class="size-5" aria-hidden="true" />
                    </span>
                    <span class="min-w-0 flex-1 truncate text-sm">{{
                      nameOf(choice)
                    }}</span>
                    <span
                      v-if="choice.archived"
                      class="text-muted-foreground text-xs"
                      >{{ t("admin.promotions.dialog.archived") }}</span
                    >
                    <span
                      class="text-muted-foreground flex shrink-0 items-center gap-1 text-xs"
                    >
                      <template
                        v-if="selected.some((item) => item.id === choice.id)"
                        ><IconCheck class="size-4" aria-hidden="true" />{{
                          t("admin.promotions.dialog.added")
                        }}</template
                      >
                      <template v-else
                        ><IconPlus class="size-4" aria-hidden="true" />{{
                          t("admin.promotions.dialog.add")
                        }}</template
                      >
                    </span>
                  </button>
                </li>
              </ul>
              <p
                v-else-if="query.trim()"
                class="text-muted-foreground text-sm"
                role="status"
              >
                {{ t("admin.promotions.dialog.noResults") }}
              </p>
            </div>

            <p
              v-if="matchCount !== null"
              data-slot="promotion-match"
              role="status"
              :class="
                matchCount === 0
                  ? 'text-destructive text-sm'
                  : 'text-muted-foreground text-sm'
              "
            >
              {{
                matchCount === 0
                  ? t("admin.promotions.dialog.matchNone")
                  : t("admin.promotions.dialog.matchCount", {
                      count: number(String(matchCount)),
                    })
              }}
            </p>
          </CardContent>
        </Card>

        <AdminImageField
          v-model="image"
          purpose="promotion"
          id-prefix="promotion-image"
          :errors="{
            altFa: errors.imageAltFa?.[0] ? message('imageAltFa') : undefined,
            altEn: errors.imageAltEn?.[0] ? message('imageAltEn') : undefined,
          }"
          @busy="uploading = $event"
        />

        <div class="grid gap-3 sm:grid-cols-2" data-slot="promotion-switches">
          <div
            class="flex items-center justify-between gap-3 rounded-lg border p-3"
          >
            <Label for="promotion-marquee">{{
              t("admin.promotions.fields.showInMarquee")
            }}</Label>
            <Switch id="promotion-marquee" v-model="showInMarquee" />
          </div>
          <div
            class="flex items-center justify-between gap-3 rounded-lg border p-3"
          >
            <Label for="promotion-banner">{{
              t("admin.promotions.fields.showAsBanner")
            }}</Label>
            <Switch id="promotion-banner" v-model="showAsBanner" />
          </div>
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            :disabled="pending"
            @click="open = false"
            >{{ t("admin.promotions.dialog.cancel") }}</Button
          >
          <Button
            type="submit"
            data-slot="promotion-create"
            :loading="pending"
            :disabled="uploading"
            >{{
              editing
                ? t("admin.promotions.dialog.save")
                : t("admin.promotions.dialog.create")
            }}</Button
          >
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
