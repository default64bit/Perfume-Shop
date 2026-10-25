<script setup lang="ts">
import TextField from "~/components/design-system/TextField.vue";

// The Recipient card (checkout spec; Figma `Checkout / Another person`): the person who receives the
// order, shown only while "Send to another person" is checked. Names and phone are snapshotted on the
// order; the phone starts as the chosen address's recipient phone and is this order's override.
const { t } = useI18n();
const ctx = useCheckoutContext();
const recipient = ctx.form.recipient;
</script>

<template>
  <section data-slot="checkout-recipient" aria-labelledby="checkout-recipient-title" class="bg-shop-surface border-shop-line rounded-shop-panel flex flex-col gap-5 border p-6">
    <h2 id="checkout-recipient-title" class="text-shop-ink text-lg font-semibold">{{ t("checkout.recipient.title") }}</h2>
    <div class="grid gap-4 sm:grid-cols-2">
      <TextField
        id="checkout-recipient-given-name"
        v-model="recipient.givenName"
        :label="t('checkout.details.givenName')"
        :placeholder="t('checkout.details.givenName')"
        :error="ctx.fieldError('recipient.givenName')"
        @blur="ctx.touch('recipient.givenName')"
      />
      <TextField
        id="checkout-recipient-family-name"
        v-model="recipient.familyName"
        :label="t('checkout.details.familyName')"
        :placeholder="t('checkout.details.familyName')"
        :error="ctx.fieldError('recipient.familyName')"
        @blur="ctx.touch('recipient.familyName')"
      />
      <TextField
        id="checkout-recipient-phone"
        v-model="recipient.phone"
        :label="t('checkout.details.phone')"
        :placeholder="t('checkout.details.phonePlaceholder')"
        numeric
        type="tel"
        class="sm:col-span-2"
        :error="ctx.fieldError('recipient.phone')"
        @update:model-value="ctx.recipientPhoneEdited.value = true"
        @blur="ctx.touch('recipient.phone')"
      />
    </div>
  </section>
</template>
