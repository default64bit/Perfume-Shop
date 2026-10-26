<script setup lang="ts">
// A small count chip beside a label (the profile nav's Orders item and the Orders filter pills). It sits
// inside a link that is the inverse pill when active, so it flips to the inverse colours there. The
// number reads in the locale's digits; a count of zero is never shown (callers omit the chip).
import { toLocaleDigits } from "~~/shared/utils/locale-digits";

defineProps<{ count: number; active?: boolean }>();
const { locale } = useI18n();
const lang = computed(() => (locale.value === "en" ? "en" : "fa"));
</script>

<template>
  <span
    data-slot="count-chip"
    class="rounded-shop-pill inline-flex h-5 min-w-5 items-center justify-center px-1.5 text-[11px] leading-none font-medium"
    :class="active ? 'bg-shop-inverse-ink text-shop-inverse' : 'bg-shop-line text-shop-ink'"
  >{{ toLocaleDigits(String(count), lang) }}</span>
</template>
