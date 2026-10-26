<script setup lang="ts">
// Account (`/profile`): the names form and the read-only sign-in phone. The account loads on its own,
// so a failed read shows an inline Retry here while the shell around it stays (profile spec).
import type { NameErrors } from "~~/shared/utils/account-form";

const { t } = useI18n();
const account = useAccount();
const serverErrors = ref<NameErrors>({});
// Opened by the phone row's Change action.
const phoneChangeOpen = ref(false);

async function onSubmit(values: Parameters<typeof account.save>[0]) {
  serverErrors.value = {};
  const outcome = await account.save(values);
  if (outcome.status === "invalid") serverErrors.value = outcome.errors;
}
</script>

<template>
  <ProfileSection section="account" :error="account.isError.value && !account.account.value" @retry="account.retry()">
    <p v-if="account.isPending.value" class="sr-only" role="status">{{ t("profile.loading") }}</p>
    <AccountSkeleton v-if="account.isPending.value" />
    <AccountForm
      v-else-if="account.account.value"
      :account="account.account.value"
      :saving="account.isSaving.value"
      :server-errors="serverErrors"
      @submit="onSubmit"
      @change-phone="phoneChangeOpen = true"
    />
    <PhoneChangeDialog v-if="account.account.value" v-model:open="phoneChangeOpen" :current-phone="account.account.value.phone" />
  </ProfileSection>
</template>
