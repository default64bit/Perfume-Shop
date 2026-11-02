<script setup lang="ts">
// Addresses (`/profile/addresses`): the saved addresses as a radio list (the mark sets the default),
// with Edit, Remove and Add address. The list loads on its own, so a failed read shows an inline
// Retry here while the shell around it stays (profile spec).
import { toast } from "vue-sonner";
import type { AddressResponse } from "~~/shared/schemas/address";

const { t } = useI18n();
const addresses = useAddresses();

const groupName = `addresses-${useId()}`;
const formOpen = ref(false);
const editing = ref<AddressResponse | null>(null);
const removing = ref<AddressResponse | null>(null);
const removeOpen = ref(false);
// A failed default change leaves the native radio checked on the wrong row: re-keying redraws it.
const redraw = ref(0);

function openCreate() {
  editing.value = null;
  formOpen.value = true;
}
function openEdit(address: AddressResponse) {
  editing.value = address;
  formOpen.value = true;
}
function askRemove(address: AddressResponse) {
  removing.value = address;
  removeOpen.value = true;
}
async function setDefault(address: AddressResponse) {
  if (address.isDefault) return;
  if ((await addresses.setDefault(address.id)) !== "done") redraw.value += 1;
}
async function confirmRemove() {
  const target = removing.value;
  removeOpen.value = false;
  if (target) await addresses.remove(target.id);
}
const onSaved = () => toast.success(t("profile.addresses.saved"));
</script>

<template>
  <ProfileSection section="addresses" :error="addresses.isError.value && !addresses.hasData.value" @retry="addresses.retry()">
    <template v-if="addresses.isPending.value">
      <p class="sr-only" role="status">{{ t("profile.addresses.loading") }}</p>
      <AddressesSkeleton />
    </template>
    <template v-else-if="addresses.hasData.value">
      <EmptyState v-if="addresses.items.value.length === 0" kind="addresses" :title="t('profile.addresses.empty.title')" :description="t('profile.addresses.empty.description')">
        <template #actions>
          <ShopButton variant="outline" data-slot="address-add" @click="openCreate">{{ t("profile.addresses.add") }}</ShopButton>
        </template>
      </EmptyState>
      <div v-else class="flex flex-col gap-5">
        <div role="radiogroup" :aria-label="t('profile.addresses.ariaList')" data-slot="address-list" class="flex flex-col gap-3">
          <AddressRow
            v-for="address in addresses.items.value"
            :key="`${address.id}-${redraw}`"
            :address="address"
            :name="groupName"
            @set-default="setDefault(address)"
            @edit="openEdit(address)"
            @remove="askRemove(address)"
          />
        </div>
        <div>
          <ShopButton variant="outline" data-slot="address-add" @click="openCreate">{{ t("profile.addresses.add") }}</ShopButton>
        </div>
      </div>
    </template>
    <AddressFormDialog v-model:open="formOpen" :address="editing" @saved="onSaved" />
    <AddressRemoveDialog v-model:open="removeOpen" @confirm="confirmRemove" />
  </ProfileSection>
</template>
