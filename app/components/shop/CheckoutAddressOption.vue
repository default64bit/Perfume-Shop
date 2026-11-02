<script setup lang="ts">
// One saved address as a checkout radio option (Figma `Checkout / Light` "Delivery address"; spec
// "Delivery address"): the title is the label or else the city, then the address text, "City ·
// Province · postal code" and the recipient phone. Selecting is the native radio (arrow keys and group
// semantics come from the platform); Edit is a separate button beside the option, and there is no
// Remove at checkout.
import type { AddressResponse } from "~~/shared/schemas/address";
import { formatPhoneForDisplay, toLocaleDigits } from "~~/shared/utils/locale-digits";
import { provinceName } from "~~/shared/utils/provinces";

const props = defineProps<{ address: AddressResponse; name: string; selected: boolean }>();
const emit = defineEmits<{ select: []; edit: [] }>();
const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const id = useId();
const titleId = `checkout-address-title-${id}`;
const bodyId = `checkout-address-body-${id}`;
const title = computed(() => props.address.label || props.address.city);
const place = computed(() => `${props.address.city} · ${provinceName(props.address.province, digits.value)} · ${toLocaleDigits(props.address.postalCode, digits.value)}`);
const phone = computed(() => formatPhoneForDisplay(props.address.recipientPhone, digits.value));
</script>

<template>
  <div
    data-slot="checkout-address"
    :data-selected="selected || undefined"
    class="rounded-shop-card flex items-start gap-2 border p-5"
    :class="selected ? 'bg-shop-soft border-transparent' : 'bg-shop-surface border-shop-line'"
  >
    <label class="flex min-w-0 flex-1 cursor-pointer items-start gap-4">
      <input type="radio" :name="name" :checked="selected" :aria-labelledby="titleId" :aria-describedby="bodyId" data-slot="checkout-address-radio" class="peer sr-only" @change="emit('select')" >
      <span
        aria-hidden="true"
        class="border-shop-line bg-shop-surface peer-checked:bg-shop-inverse peer-checked:border-shop-inverse peer-focus-visible:ring-shop-ring ring-offset-shop-bg mt-1 size-4 shrink-0 rounded-full border-2 peer-focus-visible:ring-2 peer-focus-visible:ring-offset-2"
      />
      <span class="flex min-w-0 flex-1 flex-col gap-0.5">
        <span :id="titleId" data-slot="checkout-address-title" class="text-shop-ink text-sm font-medium">{{ title }}</span>
        <span :id="bodyId" class="text-shop-muted flex min-w-0 flex-col gap-0.5 text-xs leading-snug">
          <span class="line-clamp-2 whitespace-pre-line">{{ address.addressText }}</span>
          <span>{{ place }}</span>
          <span dir="ltr" class="self-start [unicode-bidi:isolate]">{{ phone }}</span>
        </span>
      </span>
    </label>
    <button
      type="button"
      data-slot="checkout-address-edit"
      :aria-label="t('profile.addresses.editLabel', { title })"
      class="focus-visible:ring-shop-ring ring-offset-shop-bg rounded-shop-pill text-shop-ink inline-flex h-9 shrink-0 items-center px-3 text-sm font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-offset-2"
      @click="emit('edit')"
    >
      {{ t("profile.addresses.edit") }}
    </button>
  </div>
</template>
