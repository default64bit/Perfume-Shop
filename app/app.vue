<script setup lang="ts">
import { ConfigProvider } from "reka-ui";
import { Toaster } from "@/components/ui/sonner";
import { useScreenPreferences } from "./composables/useScreenPreferences";
import "vue-sonner/style.css";

const { locale, localeProperties, setLocale } = useI18n();
const { screen } = useScreenPreferences();
const appearance = computed(() => screen.value.appearance);
const direction = computed(() =>
  localeProperties.value.dir === "rtl" ? "rtl" : "ltr",
);

if (locale.value !== screen.value.language) {
  await setLocale(screen.value.language);
}

useHead({
  htmlAttrs: {
    lang: computed(() => localeProperties.value.language ?? "fa-IR"),
    dir: computed(() => localeProperties.value.dir ?? "rtl"),
    "data-appearance": appearance,
    class: computed(() => (appearance.value === "dark" ? "dark" : "")),
  },
});

if (import.meta.client) {
  watch(
    appearance,
    (value) => {
      document.documentElement.dataset.appearance = value;
      document.documentElement.classList.toggle("dark", value === "dark");
    },
    { immediate: true },
  );
}
</script>

<template>
  <ConfigProvider :dir="direction">
    <NuxtLayout>
      <NuxtPage />
    </NuxtLayout>
    <Toaster rich-colors close-button :dir="direction" />
  </ConfigProvider>
</template>
