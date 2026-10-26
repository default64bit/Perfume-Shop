<script setup lang="ts">
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import AdminOrderStateBadge from "~/components/admin/AdminOrderStateBadge.vue";
import type { AdminOrderDetail } from "~~/shared/schemas/admin-order-detail";
import { nextStep, type PrimaryAction } from "~~/shared/utils/admin-order-next-step";

// The Next step card (admin-orders spec "Order detail layout"): the state, one line of what to do and the
// primary transition for an admin who may fulfil. With a cancellation request waiting the line says to decide
// it first, the button is disabled and "Open request" scrolls to the request panel.
const props = defineProps<{ order: AdminOrderDetail; pending: boolean }>();
const emit = defineEmits<{ action: [PrimaryAction] }>();
const { t } = useI18n();

const step = computed(() => nextStep(props.order));
// The button shows only for an admin who may fulfil and only where the state has a forward step.
const showPrimary = computed(() => props.order.canFulfill && step.value.primary !== null);
const blocked = computed(() => step.value.key === "requestWaiting");
const enabled = computed(() => Boolean(step.value.primary && props.order.allowedActions[step.value.primary]));

function openRequest() {
  const panel = document.getElementById("cancellation-request");
  panel?.scrollIntoView({ block: "start", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  panel?.focus({ preventScroll: true });
}
</script>

<template>
  <Card data-slot="next-step-card" :data-step="step.key">
    <CardContent class="flex flex-wrap items-center justify-between gap-4">
      <div class="flex min-w-0 items-center gap-3">
        <AdminOrderStateBadge :state="order.state" />
        <div class="grid gap-0.5">
          <h2 class="text-muted-foreground text-xs font-medium">{{ t("admin.orders.detail.nextStep.title") }}</h2>
          <p class="text-sm font-medium" data-slot="next-step-line">{{ t(`admin.orders.detail.nextStep.${step.key}`) }}</p>
        </div>
      </div>
      <div v-if="showPrimary || blocked" class="flex flex-wrap items-center gap-2">
        <Button v-if="blocked" type="button" variant="link" data-slot="open-request" @click="openRequest">{{ t("admin.orders.detail.nextStep.openRequest") }}</Button>
        <Button v-if="showPrimary" type="button" data-slot="primary-action" :disabled="!enabled || pending" :loading="pending" @click="emit('action', step.primary!)">
          {{ t(`admin.orders.detail.actions.${step.primary}`) }}
        </Button>
      </div>
    </CardContent>
  </Card>
</template>
