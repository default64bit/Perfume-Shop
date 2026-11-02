<script setup lang="ts">
// The shared address form (Figma `Profile / Add address` 121:5200; profile spec "Manage saved
// addresses"): a centered dialog at `lg` and up, a bottom drawer below, for creating an address or
// editing one (prefilled). One component serves the profile and checkout: it saves through the
// shared address API and reports the saved address with `saved`, which checkout uses to select it.
// Fields validate with the same schema as the API (after a field is left, or on Save) and the
// server's verdict shows under the field it names; the cap, a vanished address and other failures
// show as a line above Save. Closing discards the typed values and changes nothing.
import type { AddressResponse } from "~~/shared/schemas/address";
import { validateAddressForm, emptyAddressForm, formFromAddress, type AddressErrors, type AddressField, type AddressFormValues } from "~~/shared/utils/address-form";

const props = defineProps<{ address?: AddressResponse | null }>();
const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{ saved: [address: AddressResponse] }>();

const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const actions = useAddressActions();

const FORM_ID = "address-form";
const editing = computed(() => Boolean(props.address));
const values = reactive<AddressFormValues>(emptyAddressForm());
const touched = reactive<Record<AddressField, boolean>>({ label: false, province: false, city: false, postalCode: false, addressText: false, recipientPhone: false });
const serverErrors = ref<AddressErrors>({});
const dismissed = reactive<Record<AddressField, boolean>>({ label: false, province: false, city: false, postalCode: false, addressText: false, recipientPhone: false });
const formError = ref<"limit" | "missing" | "failed" | null>(null);
const saving = ref(false);

const MESSAGE_KEY = {
  required: "required",
  too_long: "tooLong",
  control_characters: "controlCharacters",
  invalid: "invalid",
  invalid_postal_code: "invalidPostalCode",
  invalid_phone: "invalidPhone",
} as const;

// Each opening starts again: empty for a new address, prefilled for an edit.
watch(
  open,
  (isOpen) => {
    if (!isOpen) return;
    Object.assign(values, props.address ? formFromAddress(props.address, digits.value) : emptyAddressForm());
    for (const field of Object.keys(touched) as AddressField[]) {
      touched[field] = false;
      dismissed[field] = false;
    }
    serverErrors.value = {};
    formError.value = null;
    saving.value = false;
  },
  { immediate: true },
);

const validation = computed(() => validateAddressForm(values));
function errorOf(field: AddressField): string | undefined {
  const server = dismissed[field] ? undefined : serverErrors.value[field];
  const local = touched[field] && !validation.value.ok ? validation.value.errors[field] : undefined;
  const key = server ?? local;
  return key ? t(`profile.addresses.errors.${MESSAGE_KEY[key]}`) : undefined;
}
function edit(field: AddressField, value: string) {
  values[field] = value;
  dismissed[field] = true;
  if (formError.value === "failed") formError.value = null;
}
const bind = (field: AddressField) => ({
  modelValue: values[field],
  error: errorOf(field),
  readonly: saving.value,
  "onUpdate:modelValue": (value: string) => edit(field, value),
  onBlur: () => (touched[field] = true),
});

async function onSubmit() {
  if (saving.value) return;
  for (const field of Object.keys(touched) as AddressField[]) touched[field] = true;
  const result = validateAddressForm(values);
  if (!result.ok) {
    await nextTick();
    document.querySelector<HTMLElement>('[data-slot="responsive-dialog-body"] [aria-invalid="true"]')?.focus();
    return;
  }
  saving.value = true;
  formError.value = null;
  serverErrors.value = {};
  const outcome = props.address ? await actions.update(props.address.id, result.input) : await actions.create(result.input);
  saving.value = false;
  switch (outcome.status) {
    case "saved":
      emit("saved", outcome.address);
      open.value = false;
      break;
    case "unauthenticated":
      open.value = false;
      break;
    case "invalid":
      serverErrors.value = outcome.errors;
      for (const field of Object.keys(dismissed) as AddressField[]) dismissed[field] = false;
      break;
    default:
      formError.value = outcome.status;
  }
}
</script>

<template>
  <ResponsiveDialog
    v-model:open="open"
    data-slot="address-form-dialog"
    :title="editing ? t('profile.addresses.form.titleEdit') : t('profile.addresses.form.titleNew')"
    :description="editing ? t('profile.addresses.form.descriptionEdit') : t('profile.addresses.form.descriptionNew')"
    :close-label="t('profile.addresses.form.close')"
  >
    <form :id="FORM_ID" data-slot="address-form" class="flex flex-col gap-4" :aria-busy="saving || undefined" novalidate @submit.prevent="onSubmit">
      <TextField v-bind="bind('label')" name="label" autocomplete="off" :label="t('profile.addresses.form.label')" :placeholder="t('profile.addresses.form.labelPlaceholder')" />
      <div class="grid gap-4 sm:grid-cols-2">
        <ProvinceSelect
          v-bind="bind('province')"
          name="province"
          :label="t('profile.addresses.form.province')"
          :placeholder="t('profile.addresses.form.provincePlaceholder')"
          :empty-label="t('profile.addresses.form.provinceEmpty')"
        />
        <TextField v-bind="bind('city')" name="city" autocomplete="address-level2" :label="t('profile.addresses.form.city')" :placeholder="t('profile.addresses.form.cityPlaceholder')" />
      </div>
      <TextField
        v-bind="bind('postalCode')"
        name="postalCode"
        numeric
        inputmode="numeric"
        autocomplete="postal-code"
        :label="t('profile.addresses.form.postalCode')"
        :placeholder="t('profile.addresses.form.postalCodePlaceholder')"
      />
      <TextField
        v-bind="bind('addressText')"
        name="addressText"
        multiline
        :rows="3"
        autocomplete="street-address"
        :label="t('profile.addresses.form.addressText')"
        :placeholder="t('profile.addresses.form.addressTextPlaceholder')"
      />
      <TextField
        v-bind="bind('recipientPhone')"
        name="recipientPhone"
        type="tel"
        numeric
        inputmode="tel"
        autocomplete="off"
        :label="t('profile.addresses.form.recipientPhone')"
        :helper="t('profile.addresses.form.recipientPhoneHelper')"
        :placeholder="t('auth.signIn.phone.placeholder')"
      />
      <p v-if="formError" data-slot="address-form-error" :data-error="formError" class="text-shop-destructive text-sm leading-snug" role="alert">
        {{ t(`profile.addresses.form.${formError}`) }}
      </p>
    </form>
    <template #footer>
      <ShopButton type="submit" :form="FORM_ID" data-slot="address-save" class="h-11.5 w-full" :loading="saving" :disabled="formError === 'limit'">
        {{ t("profile.addresses.form.save") }}
      </ShopButton>
    </template>
  </ResponsiveDialog>
</template>
