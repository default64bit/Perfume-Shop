<script setup lang="ts">
import type { NuxtError } from "#app";
import { ConfigProvider } from "reka-ui";

const props = defineProps<{ error: NuxtError }>();

const { t } = useI18n();
const localePath = useLocalePath();
// The error page always renders the storefront chrome, whatever URL failed, so an admin-path 404
// is indistinguishable from any other not-found page.
const { direction } = useRootAttributes("storefront");
useFontPreload();

const isNotFound = computed(() => props.error.statusCode === 404);
const kind = computed(() => (isNotFound.value ? "notFound" : "generic"));
</script>

<template>
  <ConfigProvider :dir="direction" :scroll-body="false">
    <NuxtLayout name="default">
      <section class="grid min-h-[60dvh] place-items-center p-6 text-center">
        <div class="flex max-w-md flex-col items-center gap-4">
          <div class="bg-shop-surface rounded-shop-pill p-4">
            <img src="/images/404.png" alt="404" class="size-44" />
          </div>
          <p class="text-shop-muted text-sm" dir="ltr">
            {{ error.statusCode }}
          </p>
          <h1 class="text-2xl font-semibold">{{ t(`error.${kind}.title`) }}</h1>
          <p class="text-shop-muted">{{ t(`error.${kind}.description`) }}</p>
          <NuxtLink
            :to="localePath('/')"
            class="bg-shop-inverse text-shop-inverse-ink rounded-shop-pill px-5 py-2.5 text-sm font-medium"
            @click="clearError()"
          >
            {{ t("error.backHome") }}
          </NuxtLink>
        </div>
      </section>
    </NuxtLayout>
  </ConfigProvider>
</template>
