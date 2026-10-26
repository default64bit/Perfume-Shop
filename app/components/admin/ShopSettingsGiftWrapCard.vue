<script setup lang="ts">
import { toast } from "vue-sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { InputGroup, InputGroupAddon } from "@/components/ui/input-group";
import { Label } from "@/components/ui/label";
import AdminPriceInput from "~/components/admin/AdminPriceInput.vue";
import ShopSettingsCard from "~/components/admin/ShopSettingsCard.vue";
import { useShopSettingsMutations } from "~/composables/admin/useAdminShopSettings";
import { giftWrapSaveSchema, SHOP_SETTINGS_TOMAN_CAP, type AdminShopSettings } from "~~/shared/schemas/admin-shop-settings";
import { errorKey } from "~~/shared/utils/shop-settings";
import { parseApiError } from "~~/shared/utils/api-error-client";
import { formatToman } from "~~/shared/utils/mega-menu";

// Gift wrap: a fee turns it on, and clearing the fee turns it off, after a confirm. Gift wrap never
// blocks checkout, so "Off" is a normal state, not a warning.
const props = defineProps<{ settings: AdminShopSettings; canEdit: boolean }>();
const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const { giftWrap, explain } = useShopSettingsMutations();

const text = (value: number | null) => (value === null ? "" : String(value));
const fee = ref(text(props.settings.giftWrapFeeToman));
const errorCode = ref<string | null>(null);
const stale = ref(false);
const confirmingOff = ref(false);

// See the delivery card: only a card holding edits that were not just saved shows the stale notice.
watch(
  () => props.settings,
  (next, previous) => {
    if (next.updatedAt === previous.updatedAt) return;
    if (fee.value !== text(previous.giftWrapFeeToman) && fee.value !== text(next.giftWrapFeeToman)) stale.value = true;
    fee.value = text(next.giftWrapFeeToman);
    errorCode.value = null;
  },
);
const on = computed(() => props.settings.giftWrapFeeToman !== null);
const dirty = computed(() => fee.value !== text(props.settings.giftWrapFeeToman));
// Typing clears the notice; reloading the current values after a conflict leaves the card unchanged, so it stays.
watch(fee, () => {
  errorCode.value = null;
  if (dirty.value) stale.value = false;
});
const error = computed(() => (errorCode.value ? t(`admin.shopSettings.errors.${errorKey(errorCode.value)}`, { min: formatToman(1, digits.value), max: formatToman(SHOP_SETTINGS_TOMAN_CAP, digits.value) }) : undefined));

async function submit() {
  if (giftWrap.isPending.value) return;
  const parsed = giftWrapSaveSchema.safeParse({ giftWrapFeeToman: fee.value === "" ? null : Number(fee.value), expectedUpdatedAt: props.settings.updatedAt });
  if (!parsed.success) {
    errorCode.value = parsed.error.issues[0]?.message ?? "invalid";
    return;
  }
  try {
    await giftWrap.mutateAsync(parsed.data);
    toast.success(t(parsed.data.giftWrapFeeToman === null ? "admin.shopSettings.toast.giftWrapOff" : "admin.shopSettings.toast.saved"));
  } catch (failed) {
    const failure = explain(failed);
    if (failure.stale) stale.value = true;
    else if (failure.fieldErrors.giftWrapFeeToman?.[0]) errorCode.value = failure.fieldErrors.giftWrapFeeToman[0];
    else if (![401, 403].includes(parseApiError(failed).status ?? 0)) toast.error(t("admin.shopSettings.toast.failed"));
  }
}

// Clearing a fee that is on turns gift wrap off, so it asks first.
function save() {
  if (fee.value === "" && on.value) confirmingOff.value = true;
  else void submit();
}
function confirmOff() {
  confirmingOff.value = false;
  void submit();
}
</script>

<template>
  <ShopSettingsCard
    id="gift-wrap"
    :title="t('admin.shopSettings.giftWrap.title')"
    :description="t('admin.shopSettings.giftWrap.description')"
    :badge="on ? t('admin.shopSettings.giftWrap.on') : t('admin.shopSettings.giftWrap.off')"
    :badge-variant="on ? 'secondary' : 'outline'"
    :can-edit="canEdit"
    :dirty="dirty"
    :saving="giftWrap.isPending.value"
    :stale="stale"
    @save="save"
  >
    <div class="grid gap-1.5">
      <Label for="shop-settings-gift-wrap-fee">{{ t("admin.shopSettings.giftWrap.fee") }}</Label>
      <InputGroup>
        <AdminPriceInput id="shop-settings-gift-wrap-fee" v-model="fee" :disabled="!canEdit" :aria-invalid="Boolean(error)" :aria-describedby="`shop-settings-gift-wrap-help${error ? ' shop-settings-gift-wrap-error' : ''}`" />
        <InputGroupAddon align="inline-end">{{ t("profile.wallet.unit") }}</InputGroupAddon>
      </InputGroup>
      <p id="shop-settings-gift-wrap-help" class="text-muted-foreground text-sm">{{ t("admin.shopSettings.giftWrap.feeHelp") }}</p>
      <p v-if="error" id="shop-settings-gift-wrap-error" class="text-destructive text-sm" role="alert">{{ error }}</p>
    </div>
  </ShopSettingsCard>

  <AlertDialog v-model:open="confirmingOff">
    <AlertDialogContent data-slot="gift-wrap-off-dialog">
      <AlertDialogHeader>
        <AlertDialogTitle>{{ t("admin.shopSettings.giftWrap.offTitle") }}</AlertDialogTitle>
        <AlertDialogDescription>{{ t("admin.shopSettings.giftWrap.offBody") }}</AlertDialogDescription>
      </AlertDialogHeader>
      <AlertDialogFooter>
        <AlertDialogCancel>{{ t("admin.shopSettings.giftWrap.offCancel") }}</AlertDialogCancel>
        <AlertDialogAction @click="confirmOff">{{ t("admin.shopSettings.giftWrap.offConfirm") }}</AlertDialogAction>
      </AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>
</template>
