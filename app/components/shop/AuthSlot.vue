<script setup lang="ts">
import ShopButton from "~/components/design-system/ShopButton.vue";

// A fixed-size box so the skeleton, the Login pill and the avatar occupy the same space: the
// shell adds nothing to layout shift when the session resolves.
const { t } = useI18n();
const dialog = useSignInDialog();
</script>

<template>
  <div class="grid shrink-0 place-items-center" data-slot="auth-slot">
    <AuthState>
      <template #placeholder>
        <span
          aria-hidden="true"
          data-slot="auth-skeleton"
          class="bg-shop-soft rounded-shop-pill block h-10.25 w-full motion-safe:animate-pulse"
        />
      </template>
      <template #guest>
        <ShopButton class="w-auto h-auto py-2" @click="dialog.open()">{{
          t("nav.login")
        }}</ShopButton>
      </template>
      <template #user="{ user, isAdmin }">
        <UserMenu :given-name="user?.givenName ?? null" :is-admin="isAdmin" />
      </template>
    </AuthState>
  </div>
</template>
