<script setup lang="ts">
import { toast } from "vue-sonner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import ShopSettingsCard from "~/components/admin/ShopSettingsCard.vue";
import { useShopSettingsMutations } from "~/composables/admin/useAdminShopSettings";
import { TRACKING_PREFIX_MAX, trackingSaveSchema, type AdminShopSettings } from "~~/shared/schemas/admin-shop-settings";
import { parseApiError } from "~~/shared/utils/api-error-client";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { errorKey, TRACKING_EXAMPLE_CODE, trackingLink } from "~~/shared/utils/shop-settings";

// Order tracking: the Iran Post URL prefix. The link of an order is the prefix plus its URL-encoded
// code; nothing is fetched or checked. Clearing it is allowed freely: codes then show without a link.
const props = defineProps<{ settings: AdminShopSettings; canEdit: boolean }>();
const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const { tracking, explain } = useShopSettingsMutations();

const prefix = ref(props.settings.trackingUrlPrefix ?? "");
const errorCode = ref<string | null>(null);
const stale = ref(false);

// See the delivery card. The typed prefix is compared as it would be saved (trimmed), so our own save of a
// padded value does not count as a change made by someone else.
watch(
  () => props.settings,
  (next, previous) => {
    if (next.updatedAt === previous.updatedAt) return;
    const typedNow = trackingSaveSchema.shape.trackingUrlPrefix.safeParse(prefix.value);
    const edited = prefix.value !== (previous.trackingUrlPrefix ?? "");
    const landed = typedNow.success && typedNow.data === next.trackingUrlPrefix;
    if (edited && !landed) stale.value = true;
    prefix.value = next.trackingUrlPrefix ?? "";
    errorCode.value = null;
  },
);
const dirty = computed(() => prefix.value !== (props.settings.trackingUrlPrefix ?? ""));
// Typing clears the notice; reloading the current values after a conflict leaves the card unchanged, so it stays.
watch(prefix, () => {
  errorCode.value = null;
  if (dirty.value) stale.value = false;
});
const configured = computed(() => props.settings.trackingUrlPrefix !== null);
// The preview follows what is typed while it is a valid prefix, and what is saved otherwise.
const typed = computed(() => trackingSaveSchema.shape.trackingUrlPrefix.safeParse(prefix.value));
const previewLink = computed(() => trackingLink(typed.value.success ? typed.value.data : props.settings.trackingUrlPrefix, TRACKING_EXAMPLE_CODE));
const error = computed(() => (errorCode.value ? t(`admin.shopSettings.errors.tracking.${errorKey(errorCode.value)}`, { max: toLocaleDigits(String(TRACKING_PREFIX_MAX), digits.value) }) : undefined));

async function save() {
  if (tracking.isPending.value) return;
  const parsed = trackingSaveSchema.safeParse({ trackingUrlPrefix: prefix.value, expectedUpdatedAt: props.settings.updatedAt });
  if (!parsed.success) {
    errorCode.value = parsed.error.issues[0]?.message ?? "invalid";
    return;
  }
  try {
    await tracking.mutateAsync(parsed.data);
    toast.success(t(parsed.data.trackingUrlPrefix === null ? "admin.shopSettings.toast.trackingCleared" : "admin.shopSettings.toast.saved"));
  } catch (failed) {
    const failure = explain(failed);
    if (failure.stale) stale.value = true;
    else if (failure.fieldErrors.trackingUrlPrefix?.[0]) errorCode.value = failure.fieldErrors.trackingUrlPrefix[0];
    else if (![401, 403].includes(parseApiError(failed).status ?? 0)) toast.error(t("admin.shopSettings.toast.failed"));
  }
}
</script>

<template>
  <ShopSettingsCard
    id="tracking"
    :title="t('admin.shopSettings.tracking.title')"
    :description="t('admin.shopSettings.tracking.description')"
    :badge="configured ? t('admin.shopSettings.tracking.configured') : t('admin.shopSettings.tracking.notConfigured')"
    :badge-variant="configured ? 'secondary' : 'outline'"
    :can-edit="canEdit"
    :dirty="dirty"
    :saving="tracking.isPending.value"
    :stale="stale"
    @save="save"
  >
    <div class="grid gap-1.5">
      <Label for="shop-settings-tracking-prefix">{{ t("admin.shopSettings.tracking.prefix") }}</Label>
      <Input
        id="shop-settings-tracking-prefix"
        v-model="prefix"
        dir="ltr"
        type="url"
        inputmode="url"
        autocomplete="off"
        placeholder="https://tracking.post.ir/q="
        :disabled="!canEdit"
        :aria-invalid="Boolean(error)"
        :aria-describedby="`shop-settings-tracking-help${error ? ' shop-settings-tracking-error' : ''}`"
      />
      <p id="shop-settings-tracking-help" class="text-muted-foreground text-sm">{{ t("admin.shopSettings.tracking.prefixHelp") }}</p>
      <p v-if="error" id="shop-settings-tracking-error" class="text-destructive text-sm" role="alert">{{ error }}</p>
    </div>
    <div class="grid gap-1" data-slot="tracking-preview">
      <p class="text-sm font-medium">{{ t("admin.shopSettings.tracking.preview") }}</p>
      <code v-if="previewLink" dir="ltr" class="bg-muted w-fit max-w-full rounded-md px-2 py-1 text-sm break-all">{{ previewLink }}</code>
      <p v-else class="text-muted-foreground text-sm">{{ t("admin.shopSettings.tracking.noLink") }}</p>
    </div>
  </ShopSettingsCard>
</template>
