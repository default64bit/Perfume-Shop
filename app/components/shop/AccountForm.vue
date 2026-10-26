<script setup lang="ts">
// The Account section's form (profile spec "Edit profile identity"; Figma `Profile / Account`
// 120:4857): given and family name, the read-only sign-in phone with its Change action, and Save. The
// Figma "Telephone" field is not rendered (the account stores no optional telephone). Save stays
// disabled until both names are valid and differ from what is saved; errors show under a field after
// it was left (never while typing) or when the server names it. There is no leave-page guard.
import { canSave, validateNames, type NameErrors, type NameField, type NameValues } from "~~/shared/utils/account-form";
import type { AccountResponse } from "~~/shared/schemas/account";
import { formatPhoneForDisplay } from "~~/shared/utils/locale-digits";

const props = defineProps<{ account: AccountResponse; saving?: boolean; serverErrors?: NameErrors }>();
const emit = defineEmits<{ submit: [values: NameValues]; "change-phone": [] }>();

const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const phone = computed(() => formatPhoneForDisplay(props.account.phone, digits.value));

const fromAccount = (account: AccountResponse): NameValues => ({ givenName: account.givenName ?? "", familyName: account.familyName ?? "" });
const values = reactive<NameValues>(fromAccount(props.account));
const touched = reactive<Record<NameField, boolean>>({ givenName: false, familyName: false });
const dismissed = reactive<Record<NameField, boolean>>({ givenName: false, familyName: false });

const saveEnabled = computed(() => canSave(values, props.account));
const validation = computed(() => validateNames(values));

// A refreshed account (after a save, or a sign-in that changed who is signed in) replaces the fields
// unless the person has typed something that is not saved yet and it is not what was just saved.
watch(
  () => props.account,
  (next, previous) => {
    const typedSomethingUnsaved = canSave(values, previous);
    const saved = fromAccount(next);
    const justSaved = validateNames(values).ok && !canSave(values, next);
    if (typedSomethingUnsaved && !justSaved) return;
    Object.assign(values, saved);
    touched.givenName = touched.familyName = false;
  },
);
// A new server verdict applies again to the field it names.
watch(
  () => props.serverErrors,
  () => {
    dismissed.givenName = dismissed.familyName = false;
  },
);

// The API's stable error keys are snake_case; the message catalog is lowerCamel.
const MESSAGE_KEY = { required: "required", too_long: "tooLong", control_characters: "controlCharacters", invalid: "invalid" } as const;

function errorOf(field: NameField): string | undefined {
  const server = dismissed[field] ? undefined : props.serverErrors?.[field];
  const local = touched[field] && !validation.value.ok ? validation.value.errors[field] : undefined;
  const key = server ?? local;
  return key ? t(`profile.account.errors.${MESSAGE_KEY[key]}`) : undefined;
}
function edit(field: NameField, value: string) {
  values[field] = value;
  dismissed[field] = true;
}
function onSubmit() {
  touched.givenName = touched.familyName = true;
  const result = validateNames(values);
  if (!result.ok || !saveEnabled.value) return;
  emit("submit", result.values);
}
</script>

<template>
  <form data-slot="account-form" class="flex flex-col gap-6" :aria-busy="saving || undefined" novalidate @submit.prevent="onSubmit">
    <div class="bg-shop-surface border-shop-line rounded-shop-panel flex flex-col gap-4 border p-6">
      <div class="grid gap-4 md:grid-cols-2">
        <TextField
          :model-value="values.givenName"
          name="givenName"
          autocomplete="given-name"
          :label="t('profile.account.givenName.label')"
          :placeholder="t('profile.account.givenName.placeholder')"
          :error="errorOf('givenName')"
          :readonly="saving"
          @update:model-value="edit('givenName', $event)"
          @blur="touched.givenName = true"
        />
        <TextField
          :model-value="values.familyName"
          name="familyName"
          autocomplete="family-name"
          :label="t('profile.account.familyName.label')"
          :placeholder="t('profile.account.familyName.placeholder')"
          :error="errorOf('familyName')"
          :readonly="saving"
          @update:model-value="edit('familyName', $event)"
          @blur="touched.familyName = true"
        />
      </div>
      <TextField :model-value="phone" name="phone" numeric inputmode="tel" readonly autocomplete="off" :label="t('profile.account.phone.label')">
        <template #action>
          <button
            type="button"
            data-slot="change-phone"
            :aria-label="t('profile.account.phone.changeLabel')"
            class="text-shop-ink hover:bg-shop-soft focus-visible:ring-shop-ring ring-offset-shop-surface rounded-shop-pill h-8 px-3 text-sm font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-offset-2"
            @click="emit('change-phone')"
          >
            {{ t("profile.account.phone.change") }}
          </button>
        </template>
      </TextField>
    </div>
    <div>
      <ShopButton type="submit" data-slot="account-save" :loading="saving" :disabled="!saveEnabled">{{ t("profile.account.save") }}</ShopButton>
    </div>
  </form>
</template>
