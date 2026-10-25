<script setup lang="ts">
import TextField from "~/components/design-system/TextField.vue";
import ShopCheckbox from "~/components/design-system/ShopCheckbox.vue";

// "Your details" (checkout spec; Figma `Checkout / Light`): given and family name prefilled from the
// account and editable (an edit applies to this order only), the verified account phone read-only with
// no Change action, an optional telephone, and "Send to another person", which reveals the Recipient card.
const { t } = useI18n();
const ctx = useCheckoutContext();
const { form } = ctx;
</script>

<template>
  <section data-slot="checkout-details" aria-labelledby="checkout-details-title" class="bg-shop-surface border-shop-line rounded-shop-panel flex flex-col gap-5 border p-6">
    <h2 id="checkout-details-title" class="text-shop-ink text-lg font-semibold">{{ t("checkout.details.title") }}</h2>
    <ShopCheckbox v-model="form.sendToOther" data-slot="checkout-send-other">{{ t("checkout.details.sendToOther") }}</ShopCheckbox>
    <div class="grid gap-4 sm:grid-cols-2">
      <TextField
        id="checkout-given-name"
        v-model="form.givenName"
        :label="t('checkout.details.givenName')"
        :placeholder="t('checkout.details.givenName')"
        autocomplete="given-name"
        :error="ctx.fieldError('givenName')"
        @update:model-value="ctx.namesEdited.value = true"
        @blur="ctx.touch('givenName')"
      />
      <TextField
        id="checkout-family-name"
        v-model="form.familyName"
        :label="t('checkout.details.familyName')"
        :placeholder="t('checkout.details.familyName')"
        autocomplete="family-name"
        :error="ctx.fieldError('familyName')"
        @update:model-value="ctx.namesEdited.value = true"
        @blur="ctx.touch('familyName')"
      />
      <TextField id="checkout-phone" :model-value="ctx.phoneText.value" :label="t('checkout.details.phone')" :helper="t('checkout.details.phoneHelper')" numeric readonly autocomplete="tel" />
      <TextField
        id="checkout-telephone"
        v-model="form.telephone"
        :label="t('checkout.details.telephone')"
        :placeholder="t('checkout.details.telephone')"
        numeric
        type="tel"
        autocomplete="off"
        :error="ctx.fieldError('telephone')"
        @blur="ctx.touch('telephone')"
      />
    </div>
  </section>
</template>
