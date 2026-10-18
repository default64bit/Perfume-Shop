<script setup lang="ts">
import type { NuxtError } from "#app";

const props = defineProps<{ error: NuxtError }>();

const { t } = useI18n();
const localePath = useLocalePath();
// The error page always renders on the storefront surface, whatever URL failed.
useRootAttributes("storefront");
useFontPreload();

const isNotFound = computed(() => props.error.statusCode === 404);
const kind = computed(() => (isNotFound.value ? "notFound" : "generic"));
</script>

<template>
  <main
    class="bg-background text-foreground grid min-h-dvh place-items-center p-6 text-center"
  >
    <div class="flex max-w-md flex-col items-center gap-4">
      <p class="text-muted-foreground text-sm" dir="ltr">
        {{ error.statusCode }}
      </p>
      <h1 class="text-2xl font-semibold">{{ t(`error.${kind}.title`) }}</h1>
      <p class="text-muted-foreground">{{ t(`error.${kind}.description`) }}</p>
      <NuxtLink
        :to="localePath('/')"
        class="bg-primary text-primary-foreground rounded-shop-pill px-5 py-2.5 text-sm font-medium"
        @click="clearError()"
      >
        {{ t("error.backHome") }}
      </NuxtLink>
    </div>
  </main>
</template>
