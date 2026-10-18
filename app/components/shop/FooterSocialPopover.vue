<script setup lang="ts">
// Social profiles as text links (no brand icons in v1); every link opens safely in a new tab.
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

defineProps<{ links: { platform: string; url: string }[] }>();
const { t } = useI18n();
</script>

<template>
  <Popover>
    <PopoverTrigger as-child>
      <button type="button" data-slot="footer-social" class="hover:text-shop-ink text-start underline-offset-4 hover:underline">
        {{ t("footer.social") }}
      </button>
    </PopoverTrigger>
    <PopoverContent side="top" class="bg-shop-popover text-shop-ink border-shop-line rounded-shop-panel shadow-shop-lg w-56">
      <ul class="grid gap-2">
        <li v-for="link in links" :key="link.url">
          <a :href="link.url" target="_blank" rel="noopener noreferrer" class="underline-offset-4 hover:underline">{{ link.platform }}</a>
        </li>
      </ul>
    </PopoverContent>
  </Popover>
</template>
