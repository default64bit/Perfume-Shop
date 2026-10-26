<script setup lang="ts">
import { IconStar, IconStarFilled } from "@tabler/icons-vue";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";

// Five small stars for a 1–5 ranking in an admin table or sheet, with the number as screen-reader text.
const props = defineProps<{ ranking: number }>();
const { t, locale } = useI18n();
const label = computed(() => t("admin.reviews.stars", { n: toLocaleDigits(String(props.ranking), locale.value === "en" ? "en" : "fa") }));
</script>

<template>
  <span class="inline-flex items-center gap-0.5" data-slot="admin-ranking-stars">
    <template v-for="n in 5" :key="n">
      <IconStarFilled v-if="n <= ranking" class="size-3.5 text-amber-500" aria-hidden="true" />
      <IconStar v-else class="text-muted-foreground size-3.5" aria-hidden="true" />
    </template>
    <span class="sr-only">{{ label }}</span>
  </span>
</template>
