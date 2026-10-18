<script setup lang="ts">
// The thin fallback for deep links and private-route guards: the same sign-in component as the
// dialog, inline in a card. Uncached and noindex via the route rules; the server already redirects
// signed-in visitors, and `useSignInOutcome` sends everyone else on after success.
const { t } = useI18n();
// Mounting the dialog composable restores any pending intent from sessionStorage, so its context line shows here.
useSignInDialog();
const heading = ref({ title: t("auth.signIn.title"), description: t("auth.signIn.description") });
useHead({ title: () => t("auth.signIn.title"), meta: [{ name: "robots", content: "noindex" }] });
</script>

<template>
  <section class="px-shop-page mx-auto flex max-w-[calc(480px+2*var(--spacing-shop-page))] justify-center py-12">
    <div class="rounded-shop-panel bg-shop-popover border-shop-line shadow-shop-lg w-full max-w-105 border p-6">
      <h1 class="text-shop-ink mb-1 text-xl font-semibold">{{ heading.title }}</h1>
      <p class="text-shop-muted mb-4 text-sm">{{ heading.description }}</p>
      <SignInForm @heading="heading = $event" />
    </div>
  </section>
</template>
