<script setup lang="ts">
// Renders the visitor's auth state. On cached pages the server never knows the session, so the
// `#placeholder` slot is what the server (and every first paint) renders; failure settles silently
// to the guest state and never blocks the page.
const { state, user } = useAuthSession();
</script>

<template>
  <slot v-if="state === 'loading'" name="placeholder" />
  <slot v-else-if="state === 'user' || state === 'admin'" name="user" :user="user" :is-admin="state === 'admin'" />
  <slot v-else name="guest" />
</template>
