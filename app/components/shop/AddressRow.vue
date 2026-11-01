<script setup lang="ts">
// One saved address as a radio option (Figma `Address option` 110:209; profile spec "Manage saved
// addresses"). The mark sets the default; the title is the label or else the city; the body is the
// address text clamped to two lines, "City · Province · postal code" and the recipient phone; the
// default row is filled and carries a "Default" badge. Edit and Remove are separate buttons next to
// the option, never inside it. The radio is native: arrow keys and group semantics come from the
// platform, and the radios of one list share `name`.
import type { AddressResponse } from "~~/shared/schemas/address";
import { formatPhoneForDisplay, toLocaleDigits } from "~~/shared/utils/locale-digits";
import { provinceName } from "~~/shared/utils/provinces";

const props = defineProps<{ address: AddressResponse; name: string }>();
const emit = defineEmits<{ "set-default": []; edit: []; remove: [] }>();

const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const id = useId();
const titleId = `address-title-${id}`;
const bodyId = `address-body-${id}`;

const title = computed(() => props.address.label || props.address.city);
const place = computed(() => `${props.address.city} · ${provinceName(props.address.province, digits.value)} · ${toLocaleDigits(props.address.postalCode, digits.value)}`);
const phone = computed(() => formatPhoneForDisplay(props.address.recipientPhone, digits.value));

const actionClass =
  "focus-visible:ring-shop-ring ring-offset-shop-bg rounded-shop-pill inline-flex h-9 items-center px-3 text-sm font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-offset-2";
</script>

<template>
  <div
    data-slot="address-row"
    :data-default="address.isDefault || undefined"
    class="rounded-shop-card flex items-start gap-2 border p-5"
    :class="address.isDefault ? 'bg-shop-soft border-transparent' : 'bg-shop-surface border-shop-line'"
  >
    <label class="flex min-w-0 flex-1 cursor-pointer items-start gap-4">
      <input
        type="radio"
        :name="name"
        :checked="address.isDefault"
        :aria-labelledby="titleId"
        :aria-describedby="bodyId"
        data-slot="address-radio"
        class="peer sr-only"
        @change="emit('set-default')"
      />
      <span
        aria-hidden="true"
        class="border-shop-line bg-shop-surface peer-checked:bg-shop-inverse peer-checked:border-shop-inverse peer-focus-visible:ring-shop-ring ring-offset-shop-bg mt-1 size-4 shrink-0 rounded-full border-2 peer-focus-visible:ring-2 peer-focus-visible:ring-offset-2"
      />
      <span class="flex min-w-0 flex-1 flex-col gap-0.5">
        <span class="flex flex-wrap items-center gap-2">
          <span :id="titleId" data-slot="address-title" class="text-shop-ink text-sm font-medium">{{ title }}</span>
          <span v-if="address.isDefault" data-slot="address-default-badge" class="bg-shop-inverse text-shop-inverse-ink rounded-shop-pill px-2 py-0.5 text-[11px] font-medium">
            {{ t("profile.addresses.defaultBadge") }}
          </span>
        </span>
        <span :id="bodyId" class="text-shop-muted flex min-w-0 flex-col gap-0.5 text-xs leading-snug">
          <span data-slot="address-text" class="line-clamp-2 whitespace-pre-line">{{ address.addressText }}</span>
          <span data-slot="address-place">{{ place }}</span>
          <span data-slot="address-phone" dir="ltr" class="self-start [unicode-bidi:isolate]">{{ phone }}</span>
        </span>
      </span>
    </label>
    <div class="flex shrink-0 items-center gap-1">
      <button type="button" data-slot="address-edit" :aria-label="t('profile.addresses.editLabel', { title })" :class="[actionClass, 'text-shop-ink']" @click="emit('edit')">
        {{ t("profile.addresses.edit") }}
      </button>
      <button type="button" data-slot="address-remove" :aria-label="t('profile.addresses.removeLabel', { title })" :class="[actionClass, 'text-shop-destructive']" @click="emit('remove')">
        {{ t("profile.addresses.remove") }}
      </button>
    </div>
  </div>
</template>
