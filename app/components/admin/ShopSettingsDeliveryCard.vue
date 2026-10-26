<script setup lang="ts">
import { toast } from "vue-sonner";
import { InputGroup, InputGroupAddon } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import AdminPriceInput from "~/components/admin/AdminPriceInput.vue";
import ShopSettingsCard from "~/components/admin/ShopSettingsCard.vue";
import { useShopSettingsMutations } from "~/composables/admin/useAdminShopSettings";
import { deliverySaveSchema, SHOP_SETTINGS_TOMAN_CAP, type AdminShopSettings } from "~~/shared/schemas/admin-shop-settings";
import { errorKey } from "~~/shared/utils/shop-settings";
import { parseApiError } from "~~/shared/utils/api-error-client";
import { formatToman } from "~~/shared/utils/mega-menu";

// Delivery: the fee and the free-delivery threshold, saved together. Once configured it can be changed
// but never cleared, so an empty field is an error, not a way to close the shop.
const props = defineProps<{ settings: AdminShopSettings; canEdit: boolean }>();
const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const { delivery, explain } = useShopSettingsMutations();

const text = (value: number | null) => (value === null ? "" : String(value));
const fee = ref(text(props.settings.deliveryFeeToman));
const threshold = ref(text(props.settings.freeDeliveryThresholdToman));
const errors = ref<Record<string, string>>({});
const stale = ref(false);

// A new version (our own save, another card's save, or the current values after a conflict) replaces what
// is typed. A card holding edits that match neither the old nor the new values was reset under the admin,
// so it says so; an untouched card, or one whose save just landed, resets silently.
watch(
  () => props.settings,
  (next, previous) => {
    if (next.updatedAt === previous.updatedAt) return;
    const edited = fee.value !== text(previous.deliveryFeeToman) || threshold.value !== text(previous.freeDeliveryThresholdToman);
    const landed = fee.value === text(next.deliveryFeeToman) && threshold.value === text(next.freeDeliveryThresholdToman);
    if (edited && !landed) stale.value = true;
    fee.value = text(next.deliveryFeeToman);
    threshold.value = text(next.freeDeliveryThresholdToman);
    errors.value = {};
  },
);
const dirty = computed(() => fee.value !== text(props.settings.deliveryFeeToman) || threshold.value !== text(props.settings.freeDeliveryThresholdToman));
// Typing clears the notice; reloading the current values after a conflict leaves the card unchanged, so it stays.
watch([fee, threshold], () => {
  errors.value = {};
  if (dirty.value) stale.value = false;
});
const badge = computed(() => (props.settings.deliveryConfigured ? t("admin.shopSettings.delivery.configured") : t("admin.shopSettings.delivery.notConfigured")));
const range = (min: number) => ({ min: formatToman(min, digits.value), max: formatToman(SHOP_SETTINGS_TOMAN_CAP, digits.value) });
const message = (field: "fee" | "threshold") => (errors.value[field] ? t(`admin.shopSettings.errors.${errorKey(errors.value[field])}`, range(field === "fee" ? 0 : 1)) : undefined);
const FIELDS = { deliveryFeeToman: "fee", freeDeliveryThresholdToman: "threshold" } as const;

async function save() {
  if (delivery.isPending.value) return;
  const parsed = deliverySaveSchema.safeParse({
    deliveryFeeToman: fee.value === "" ? undefined : Number(fee.value),
    freeDeliveryThresholdToman: threshold.value === "" ? undefined : Number(threshold.value),
    expectedUpdatedAt: props.settings.updatedAt,
  });
  if (!parsed.success) {
    errors.value = Object.fromEntries(parsed.error.issues.flatMap((issue) => (issue.path[0] === "deliveryFeeToman" || issue.path[0] === "freeDeliveryThresholdToman" ? [[FIELDS[issue.path[0]], issue.message]] : [])));
    return;
  }
  try {
    await delivery.mutateAsync(parsed.data);
    toast.success(t("admin.shopSettings.toast.saved"));
  } catch (error) {
    const failure = explain(error);
    if (failure.stale) stale.value = true;
    else if (Object.keys(failure.fieldErrors).length) {
      errors.value = Object.fromEntries(Object.entries(failure.fieldErrors).flatMap(([field, codes]) => (field in FIELDS ? [[FIELDS[field as keyof typeof FIELDS], codes[0]!]] : [])));
    } else if (![401, 403].includes(parseApiError(error).status ?? 0)) toast.error(t("admin.shopSettings.toast.failed"));
  }
}
</script>

<template>
  <ShopSettingsCard
    id="delivery"
    :title="t('admin.shopSettings.delivery.title')"
    :description="t('admin.shopSettings.delivery.description')"
    :badge="badge"
    :badge-variant="settings.deliveryConfigured ? 'secondary' : 'destructive'"
    :can-edit="canEdit"
    :dirty="dirty"
    :saving="delivery.isPending.value"
    :stale="stale"
    @save="save"
  >
    <div class="grid gap-1.5">
      <Label for="shop-settings-fee">{{ t("admin.shopSettings.delivery.fee") }}</Label>
      <InputGroup>
        <AdminPriceInput id="shop-settings-fee" v-model="fee" :disabled="!canEdit" :aria-invalid="Boolean(message('fee'))" :aria-describedby="`shop-settings-fee-help${message('fee') ? ' shop-settings-fee-error' : ''}`" />
        <InputGroupAddon align="inline-end">{{ t("profile.wallet.unit") }}</InputGroupAddon>
      </InputGroup>
      <p id="shop-settings-fee-help" class="text-muted-foreground text-sm">{{ t("admin.shopSettings.delivery.feeHelp") }}</p>
      <p v-if="message('fee')" id="shop-settings-fee-error" class="text-destructive text-sm" role="alert">{{ message("fee") }}</p>
    </div>
    <div class="grid gap-1.5">
      <Label for="shop-settings-threshold">{{ t("admin.shopSettings.delivery.threshold") }}</Label>
      <InputGroup>
        <AdminPriceInput id="shop-settings-threshold" v-model="threshold" :disabled="!canEdit" :aria-invalid="Boolean(message('threshold'))" :aria-describedby="`shop-settings-threshold-help${message('threshold') ? ' shop-settings-threshold-error' : ''}`" />
        <InputGroupAddon align="inline-end">{{ t("profile.wallet.unit") }}</InputGroupAddon>
      </InputGroup>
      <p id="shop-settings-threshold-help" class="text-muted-foreground text-sm">{{ t("admin.shopSettings.delivery.thresholdHelp") }}</p>
      <p v-if="message('threshold')" id="shop-settings-threshold-error" class="text-destructive text-sm" role="alert">{{ message("threshold") }}</p>
    </div>
  </ShopSettingsCard>
</template>
