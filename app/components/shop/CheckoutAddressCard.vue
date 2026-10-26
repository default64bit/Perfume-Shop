<script setup lang="ts">
import { IconPlus } from "@tabler/icons-vue";
import { ADDRESS_LIMIT, type AddressResponse } from "~~/shared/schemas/address";

// "Delivery address" (checkout spec; orders spec "An address is created, then selected"): the saved
// addresses as radio rows with the default preselected, Add address and Edit through the shared
// address dialog (the saved address is selected afterwards), and the profile's cap message at 10.
const { t } = useI18n();
const ctx = useCheckoutContext();
const groupName = `checkout-address-${useId()}`;
const formOpen = ref(false);
const editing = ref<AddressResponse | null>(null);
const atLimit = computed(() => ctx.addresses.items.value.length >= ADDRESS_LIMIT);

function openCreate() {
  editing.value = null;
  formOpen.value = true;
}
function openEdit(address: AddressResponse) {
  editing.value = address;
  formOpen.value = true;
}
const onSaved = (address: AddressResponse) => ctx.chooseAddress(address.id);
const error = computed(() => ctx.fieldError("addressId"));
</script>

<template>
  <section data-slot="checkout-addresses" aria-labelledby="checkout-address-title" class="bg-shop-surface border-shop-line rounded-shop-panel flex flex-col gap-4 border p-6">
    <h2 id="checkout-address-title" class="text-shop-ink text-lg font-semibold">{{ t("checkout.address.title") }}</h2>

    <template v-if="ctx.addresses.isPending.value">
      <p class="sr-only" role="status">{{ t("profile.addresses.loading") }}</p>
      <AddressesSkeleton />
    </template>
    <InlineRetry v-else-if="!ctx.addresses.hasData.value" :message="t('checkout.address.loadFailed')" @retry="ctx.addresses.retry()" />
    <template v-else>
      <p v-if="ctx.addresses.items.value.length === 0" data-slot="checkout-address-empty" class="text-shop-muted text-sm">{{ t("checkout.address.empty") }}</p>
      <div
        v-else
        id="checkout-address-group"
        tabindex="-1"
        role="radiogroup"
        :aria-label="t('profile.addresses.ariaList')"
        :aria-invalid="error ? 'true' : undefined"
        :aria-describedby="error ? 'checkout-address-error' : undefined"
        data-slot="checkout-address-list"
        class="flex flex-col gap-3 outline-none"
      >
        <CheckoutAddressOption
          v-for="address in ctx.addresses.items.value"
          :key="address.id"
          :address="address"
          :name="groupName"
          :selected="address.id === ctx.form.addressId"
          @select="ctx.chooseAddress(address.id)"
          @edit="openEdit(address)"
        />
      </div>
      <p v-if="error" id="checkout-address-error" role="alert" data-slot="checkout-address-error" class="text-shop-destructive text-[13px]">{{ error }}</p>
      <ShopButton variant="outline" data-slot="checkout-address-add" class="w-full" :disabled="atLimit" :aria-describedby="atLimit ? 'checkout-address-limit' : undefined" @click="openCreate">
        <template #icon><IconPlus :size="16" /></template>
        {{ t("profile.addresses.add") }}
      </ShopButton>
      <p v-if="atLimit" id="checkout-address-limit" data-slot="checkout-address-limit" class="text-shop-muted text-xs">{{ t("profile.addresses.form.limit") }}</p>
    </template>
    <AddressFormDialog v-model:open="formOpen" :address="editing" @saved="onSaved" />
  </section>
</template>
