<script setup lang="ts">
// The case type badge of the Payment reconciliation page (admin-payment-reconciliation spec): a case that may have kept
// money reads as an alert (the admin-scoped pending status tokens, AA in both modes), a likely-returned-automatically one
// as quiet, and the icon repeats it so colour never carries the meaning alone.
import { CircleAlert, Undo2 } from "@lucide/vue";
import { Badge } from "@/components/ui/badge";
import { isNeedsReview, type ReconciliationReason } from "~~/shared/schemas/admin-reconciliation";

const props = defineProps<{ reason: ReconciliationReason; provider?: string }>();
const { t } = useI18n();
const key = computed(() => props.reason.replace(/_(\w)/g, (_, c: string) => c.toUpperCase()));
const alert = computed(() => isNeedsReview(props.reason, props.provider));
</script>

<template>
  <Badge data-slot="case-type-badge" :data-reason="reason" :variant="alert ? 'default' : 'secondary'" :class="alert ? 'bg-status-pending text-status-pending-foreground' : undefined">
    <component :is="alert ? CircleAlert : Undo2" aria-hidden="true" />
    {{ t(`admin.reconciliation.types.${key}`) }}
  </Badge>
</template>
