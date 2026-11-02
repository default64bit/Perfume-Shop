<script setup lang="ts">
import { IconDots } from "@tabler/icons-vue";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { ReviewAction } from "~~/shared/utils/review-actions";

// The row's actions menu, rendered only when at least one moderation action applies. "Open" is
// always first. The trigger carries `data-review-actions` so the Sheet can return focus to the row,
// and shows a spinner (disabled) while a request for this review is in flight.
defineProps<{ reviewId: string; perfumeName: string; actions: ReviewAction[]; busy: boolean }>();
const emit = defineEmits<{ open: []; action: [action: ReviewAction] }>();
const { t } = useI18n();
</script>

<template>
  <DropdownMenu>
    <DropdownMenuTrigger as-child>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        :loading="busy"
        :data-review-actions="reviewId"
        :aria-label="t('admin.reviews.actions.label', { name: perfumeName })"
        @click.stop
      >
        <IconDots aria-hidden="true" />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end">
      <DropdownMenuItem @select="emit('open')">{{ t("admin.reviews.actions.open") }}</DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem v-for="action in actions" :key="action" :variant="action === 'verify' ? 'default' : 'destructive'" @select="emit('action', action)">
        {{ t(`admin.reviews.actions.${action}`) }}
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
</template>
