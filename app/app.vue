<script setup lang="ts">
import { ConfigProvider } from "reka-ui";
import { Toaster } from "@/components/ui/sonner";
import "vue-sonner/style.css";

const { surface, direction } = useRootAttributes();
const colorMode = useColorMode();
useFontPreload();

// Storefront toasts open at the inline-start edge; the admin keeps Sonner's default.
const toastPosition = computed(() =>
  surface.value === "storefront"
    ? direction.value === "rtl"
      ? "top-right"
      : "top-left"
    : "bottom-right",
);
</script>

<template>
  <ConfigProvider :dir="direction">
    <NuxtLayout>
      <NuxtPage />
    </NuxtLayout>
    <ClientOnly>
      <Toaster
        close-button
        :dir="direction"
        :theme="colorMode.value === 'dark' ? 'dark' : 'light'"
        :position="toastPosition"
      />
    </ClientOnly>
  </ConfigProvider>
</template>
