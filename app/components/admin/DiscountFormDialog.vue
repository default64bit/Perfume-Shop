<script setup lang="ts">
import { toast } from "vue-sonner";
import { Button } from "@/components/ui/button";
import AdminAnalyticsStrip from "~/components/admin/AdminAnalyticsStrip.vue";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import AdminDateTimeInput from "~/components/admin/AdminDateTimeInput.vue";
import AdminPriceInput from "~/components/admin/AdminPriceInput.vue";
import { useDiscountMutations } from "~/composables/admin/useAdminDiscounts";
import { cleanPriceInput } from "~/utils/product-form";
import { DISCOUNT_CODE_MAX, DISCOUNT_CODE_MIN, DISCOUNT_PERCENTAGE_MAX, DISCOUNT_PERCENTAGE_MIN, type AdminDiscountRow } from "~~/shared/schemas/admin-discounts";
import { parseApiError, parseFieldErrors } from "~~/shared/utils/api-error-client";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";

// One dialog for creating and editing a code (admin-discounts spec "Create and edit dialog"). An
// existing code shows its usage at the top; once used, its code text and percentage are shown disabled
// with the reason. It owns its mutations and only reports back: `saved` after a successful save,
// `stale` when the code changed under it (the page refetches).
const props = defineProps<{ discount?: AdminDiscountRow | null }>();
const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{ saved: [discount: AdminDiscountRow]; stale: [] }>();

const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const { create, save } = useDiscountMutations();
const editing = computed(() => Boolean(props.discount));
const locked = computed(() => Boolean(props.discount?.used));
const pending = computed(() => create.isPending.value || save.isPending.value);

const code = ref("");
const percentage = ref("");
const startsAt = ref("");
const endsAt = ref("");
const minSubtotal = ref("");
const maxRedemptions = ref("");
const enabled = ref(true);
const errors = ref<Record<string, string[]>>({});
const usedCount = ref<number | null>(null);

// Each opening starts from the code being edited (or a blank one starting now) with no leftover errors.
watch(open, (isOpen) => {
  if (!isOpen) return;
  const current = props.discount;
  code.value = current?.code ?? "";
  percentage.value = current ? String(current.percentage) : "";
  startsAt.value = current?.startsAt ?? new Date(Math.floor(Date.now() / 60_000) * 60_000).toISOString();
  endsAt.value = current?.endsAt ?? "";
  minSubtotal.value = current?.minSubtotalToman ? String(current.minSubtotalToman) : "";
  maxRedemptions.value = current?.maxRedemptions ? String(current.maxRedemptions) : "";
  enabled.value = current?.enabled ?? true;
  errors.value = {};
  usedCount.value = null;
}, { immediate: true });

const number = (value: string) => toLocaleDigits(value, digits.value);
const clearError = (field: string) => (errors.value = { ...errors.value, [field]: [] });
const percentageDigits = (value: string | number) => {
  percentage.value = cleanPriceInput(String(value)).slice(0, 2);
  clearError("percentage");
};

// Message codes (from the server or this form) to translated text, per field.
function message(field: string): string {
  const codeName = errors.value[field]?.[0];
  if (!codeName) return "";
  const key = ((): string => {
    if (field === "startsAt" || field === "endsAt") return codeName === "window_order" ? "windowOrder" : "dateRequired";
    if (codeName === "required") return "required";
    if (codeName === "field_locked") return "fieldLocked";
    if (field === "code") return { too_short: "codeShort", too_long: "codeLong", duplicate_code: "duplicateCode" }[codeName] ?? "codeInvalid";
    if (field === "percentage") return "percentageRange";
    if (codeName === "limit_below_usage") return "limitBelowUsage";
    return "positiveNumber";
  })();
  return t(`admin.discounts.errors.${key}`, { min: number(String(DISCOUNT_CODE_MIN)), max: number(String(DISCOUNT_CODE_MAX)), low: number(String(DISCOUNT_PERCENTAGE_MIN)), high: number(String(DISCOUNT_PERCENTAGE_MAX)), count: number(String(usedCount.value ?? 0)) });
}
const describedBy = (field: string, extra?: string) => [errors.value[field]?.length ? `discount-${field}-error` : "", extra].filter(Boolean).join(" ") || undefined;

/** The same rules the server applies, so the obvious mistakes never need a round trip. */
function validate(): Record<string, string[]> {
  const found: Record<string, string[]> = {};
  const trimmed = code.value.trim();
  if (!locked.value) {
    if (!trimmed) found.code = ["required"];
    else if (trimmed.length < DISCOUNT_CODE_MIN) found.code = ["too_short"];
    else if (trimmed.length > DISCOUNT_CODE_MAX) found.code = ["too_long"];
    else if (!/^[A-Za-z0-9_-]+$/.test(trimmed)) found.code = ["invalid"];
    const value = Number(percentage.value);
    if (!percentage.value) found.percentage = ["required"];
    else if (value < DISCOUNT_PERCENTAGE_MIN || value > DISCOUNT_PERCENTAGE_MAX) found.percentage = ["out_of_range"];
  }
  if (!startsAt.value) found.startsAt = ["required"];
  if (!endsAt.value) found.endsAt = ["required"];
  else if (startsAt.value && new Date(endsAt.value).getTime() <= new Date(startsAt.value).getTime()) found.endsAt = ["window_order"];
  if (minSubtotal.value && Number(minSubtotal.value) <= 0) found.minSubtotalToman = ["out_of_range"];
  if (maxRedemptions.value && Number(maxRedemptions.value) <= 0) found.maxRedemptions = ["out_of_range"];
  return found;
}

async function submit() {
  errors.value = validate();
  if (Object.keys(errors.value).length > 0) return;
  const body = {
    code: locked.value ? props.discount!.code : code.value.trim(),
    percentage: locked.value ? props.discount!.percentage : Number(percentage.value),
    startsAt: startsAt.value,
    endsAt: endsAt.value,
    minSubtotalToman: minSubtotal.value ? Number(minSubtotal.value) : null,
    maxRedemptions: maxRedemptions.value ? Number(maxRedemptions.value) : null,
    enabled: enabled.value,
  };
  try {
    const saved = props.discount
      ? await save.mutateAsync({ id: props.discount.id, body: { ...body, expectedUpdatedAt: props.discount.updatedAt } })
      : await create.mutateAsync(body);
    toast.success(t(editing.value ? "admin.discounts.toast.saved" : "admin.discounts.toast.created"));
    open.value = false;
    emit("saved", saved);
  } catch (error) {
    const parsed = parseApiError(error);
    const fieldErrors = parseFieldErrors(error);
    if (parsed.code === "stale_version") {
      toast.error(t("admin.discounts.toast.stale"));
      open.value = false;
      emit("stale");
    } else if (Object.keys(fieldErrors).length > 0) {
      usedCount.value = (error as { data?: { data?: { usedCount?: number } } }).data?.data?.usedCount ?? null;
      errors.value = fieldErrors;
    } else if (parsed.status !== 401 && parsed.status !== 403) toast.error(t("admin.discounts.toast.saveFailed"));
  }
}
</script>

<template>
  <Dialog v-model:open="open">
    <DialogContent class="max-h-[90dvh] overflow-y-auto sm:max-w-lg" data-slot="discount-dialog">
      <DialogHeader>
        <DialogTitle>{{ editing ? t("admin.discounts.dialog.editTitle") : t("admin.discounts.dialog.createTitle") }}</DialogTitle>
        <DialogDescription>{{ editing ? t("admin.discounts.dialog.editDescription") : t("admin.discounts.dialog.createDescription") }}</DialogDescription>
      </DialogHeader>

      <dl v-if="discount" class="grid grid-cols-3 gap-2 rounded-lg border p-3 text-sm" data-slot="discount-usage">
        <div class="grid gap-0.5"><dt class="text-muted-foreground text-xs">{{ t("admin.discounts.usage.paid") }}</dt><dd class="font-medium tabular-nums">{{ number(String(discount.usage.paid)) }}</dd></div>
        <div class="grid gap-0.5"><dt class="text-muted-foreground text-xs">{{ t("admin.discounts.usage.pending") }}</dt><dd class="font-medium tabular-nums">{{ number(String(discount.usage.pending)) }}</dd></div>
        <div class="grid gap-0.5">
          <dt class="text-muted-foreground text-xs">{{ t("admin.discounts.usage.remaining") }}</dt>
          <dd class="font-medium tabular-nums">{{ discount.usage.remaining === null ? t("admin.discounts.usage.noLimit") : number(String(discount.usage.remaining)) }}</dd>
        </div>
      </dl>
      <!-- The code's page figures since it was created (admin-discounts spec "Analytics strip"). -->
      <AdminAnalyticsStrip v-if="discount" :id="discount.id" strip-key="discount" />

      <form class="grid gap-4" novalidate @submit.prevent="submit">
        <div class="grid gap-1.5">
          <Label for="discount-code">{{ t("admin.discounts.fields.code") }}</Label>
          <Input id="discount-code" v-model="code" dir="ltr" class="font-mono" autocomplete="off" :disabled="locked" :aria-invalid="Boolean(errors.code?.length)" :aria-describedby="describedBy('code', locked ? 'discount-locked-note' : undefined)" @update:model-value="clearError('code')" />
          <p v-if="errors.code?.length" id="discount-code-error" class="text-destructive text-sm" role="alert">{{ message("code") }}</p>
        </div>
        <div class="grid gap-1.5">
          <Label for="discount-percentage">{{ t("admin.discounts.fields.percentage") }}</Label>
          <InputGroup>
            <input
              id="discount-percentage"
              data-slot="input-group-control"
              type="text"
              inputmode="numeric"
              dir="ltr"
              autocomplete="off"
              :value="number(percentage)"
              :disabled="locked"
              :aria-invalid="Boolean(errors.percentage?.length)"
              :aria-describedby="describedBy('percentage', locked ? 'discount-locked-note' : undefined)"
              class="h-9 w-full min-w-0 flex-1 border-0 bg-transparent px-2.5 py-1 text-base outline-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm"
              @input="percentageDigits(($event.target as HTMLInputElement).value)"
            />
            <InputGroupAddon align="inline-end">%</InputGroupAddon>
          </InputGroup>
          <p v-if="errors.percentage?.length" id="discount-percentage-error" class="text-destructive text-sm" role="alert">{{ message("percentage") }}</p>
        </div>
        <p v-if="locked" id="discount-locked-note" class="text-muted-foreground -mt-2 text-sm" data-slot="locked-note">{{ t("admin.discounts.dialog.locked") }}</p>

        <div class="grid gap-1.5">
          <Label as="span">{{ t("admin.discounts.fields.startsAt") }}</Label>
          <AdminDateTimeInput v-model="startsAt" :label="t('admin.discounts.fields.startsAt')" :date-label="t('admin.discounts.fields.startDate')" :time-label="t('admin.discounts.fields.startTime')" :invalid="Boolean(errors.startsAt?.length)" @update:model-value="clearError('startsAt')" />
          <p v-if="errors.startsAt?.length" id="discount-startsAt-error" class="text-destructive text-sm" role="alert">{{ message("startsAt") }}</p>
        </div>
        <div class="grid gap-1.5">
          <Label as="span">{{ t("admin.discounts.fields.endsAt") }}</Label>
          <AdminDateTimeInput v-model="endsAt" :label="t('admin.discounts.fields.endsAt')" :date-label="t('admin.discounts.fields.endDate')" :time-label="t('admin.discounts.fields.endTime')" :invalid="Boolean(errors.endsAt?.length)" @update:model-value="clearError('endsAt')" />
          <p v-if="errors.endsAt?.length" id="discount-endsAt-error" class="text-destructive text-sm" role="alert">{{ message("endsAt") }}</p>
          <p class="text-muted-foreground text-xs">{{ t("admin.discounts.dialog.windowHint") }}</p>
        </div>

        <div class="grid gap-1.5">
          <Label for="discount-min">{{ t("admin.discounts.fields.minSubtotal") }}</Label>
          <InputGroup>
            <AdminPriceInput id="discount-min" v-model="minSubtotal" placeholder="—" :aria-invalid="Boolean(errors.minSubtotalToman?.length)" :aria-describedby="describedBy('minSubtotalToman', 'discount-min-hint')" @update:model-value="clearError('minSubtotalToman')" />
            <InputGroupAddon align="inline-end">{{ t("profile.wallet.unit") }}</InputGroupAddon>
          </InputGroup>
          <p id="discount-min-hint" class="text-muted-foreground text-xs">{{ t("admin.discounts.dialog.minHint") }}</p>
          <p v-if="errors.minSubtotalToman?.length" id="discount-minSubtotalToman-error" class="text-destructive text-sm" role="alert">{{ message("minSubtotalToman") }}</p>
        </div>
        <div class="grid gap-1.5">
          <Label for="discount-limit">{{ t("admin.discounts.fields.maxRedemptions") }}</Label>
          <InputGroup>
            <AdminPriceInput id="discount-limit" v-model="maxRedemptions" :placeholder="t('admin.discounts.usage.noLimit')" :aria-invalid="Boolean(errors.maxRedemptions?.length)" :aria-describedby="describedBy('maxRedemptions', 'discount-limit-hint')" @update:model-value="clearError('maxRedemptions')" />
          </InputGroup>
          <p id="discount-limit-hint" class="text-muted-foreground text-xs">{{ t("admin.discounts.dialog.limitHint") }}</p>
          <p v-if="errors.maxRedemptions?.length" id="discount-maxRedemptions-error" class="text-destructive text-sm" role="alert">{{ message("maxRedemptions") }}</p>
        </div>

        <div class="flex items-center justify-between gap-3 rounded-lg border p-3">
          <Label for="discount-enabled" class="grid gap-0.5">
            <span>{{ t("admin.discounts.fields.enabled") }}</span>
            <span class="text-muted-foreground text-xs font-normal">{{ t("admin.discounts.dialog.enabledHint") }}</span>
          </Label>
          <Switch id="discount-enabled" v-model="enabled" />
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" :disabled="pending" @click="open = false">{{ t("admin.discounts.dialog.cancel") }}</Button>
          <Button type="submit" :loading="pending">{{ editing ? t("admin.discounts.dialog.save") : t("admin.discounts.dialog.create") }}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  </Dialog>
</template>
