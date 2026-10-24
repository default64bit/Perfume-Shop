<script setup lang="ts">
import { IconDots } from "@tabler/icons-vue";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

// The row's actions menu. "Open" always applies; the moderation actions join it per status.
// The trigger carries `data-review-actions` so the Sheet can return focus to the row that opened it.
defineProps<{ reviewId: string; perfumeName: string }>();
const emit = defineEmits<{ open: [] }>();
const { t } = useI18n();
</script>

<template>
  <DropdownMenu>
    <DropdownMenuTrigger as-child>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        :data-review-actions="reviewId"
        :aria-label="t('admin.reviews.actions.label', { name: perfumeName })"
        @click.stop
      >
        <IconDots aria-hidden="true" />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end">
      <DropdownMenuItem @select="emit('open')">{{ t("admin.reviews.actions.open") }}</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
