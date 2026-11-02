<script setup lang="ts">
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import { useCountUp } from "~/composables/admin/useCountUp";
import type { NeedsAttentionRow } from "~~/shared/schemas/admin-dashboard";

// The inside of one Needs attention row: the label with its secondary lines, and the count (counting up once).
const props = defineProps<{ row: NeedsAttentionRow; label: string; age: string | null; bankDetails: string | null }>();
const { num } = useAdminOrderFormat();
const shown = useCountUp(computed(() => props.row.count));
</script>

<template>
  <span class="flex min-w-0 flex-col">
    <span class="text-sm">{{ label }}</span>
    <span v-if="age" data-slot="needs-attention-age" class="text-muted-foreground text-xs">{{ age }}</span>
    <span v-if="bankDetails" data-slot="needs-attention-bank-details" class="text-muted-foreground text-xs">{{ bankDetails }}</span>
  </span>
  <span data-slot="needs-attention-count" class="shrink-0 text-lg font-semibold tabular-nums" :aria-label="num(row.count)">{{ num(shown) }}</span>
</template>
