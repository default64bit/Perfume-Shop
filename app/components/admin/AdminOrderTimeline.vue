<script setup lang="ts">
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import type { TimelineEntry } from "~~/shared/schemas/admin-order-detail";
import { errorKey } from "~~/shared/utils/shop-settings";

// The timeline (admin-orders spec "Order detail layout"): one list, newest first, built from the order's own
// records on the server. Each row names what happened, who did it (shopper, an admin by name, or the system),
// the reason when there is one, and the date and time in Asia/Tehran.
defineProps<{ entries: TimelineEntry[] }>();
const { t, te, money, dateTime } = useAdminOrderFormat();

const camel = (value: string) => value.replace(/[-_]([a-z])/g, (_, letter: string) => letter.toUpperCase());
const stateLabel = (state: string) => t(`admin.orders.states.${camel(state)}`).toLocaleLowerCase();

function title(entry: TimelineEntry): string {
  const key = camel(entry.kind);
  if (entry.kind === "state_changed") return t(`admin.orders.detail.timeline.events.${key}`, { state: stateLabel(entry.state ?? "") });
  if (entry.kind === "tracking_updated") return entry.trackingCode ? t("admin.orders.detail.timeline.events.trackingUpdated", { code: entry.trackingCode }) : t("admin.orders.detail.timeline.events.trackingRemoved");
  if (entry.kind === "refund_recorded") return t(`admin.orders.detail.timeline.events.${key}`, { amount: money(entry.amountToman ?? 0) });
  return t(`admin.orders.detail.timeline.events.${key}`);
}

/** A known reason code reads as copy; free text (a correction's reason, a rejection reason) is shown as written. */
function reason(entry: TimelineEntry): string | null {
  if (!entry.reason) return null;
  const known = entry.kind === "cancellation_requested" ? `admin.orders.detail.request.reasons.${errorKey(entry.reason)}` : `admin.orders.detail.timeline.reasons.${errorKey(entry.reason)}`;
  return te(known) ? t(known) : entry.reason;
}

const actor = (entry: TimelineEntry) => (entry.actor.kind === "admin" && entry.actor.name ? entry.actor.name : t(`admin.orders.detail.timeline.actors.${entry.actor.kind}`));
</script>

<template>
  <Card data-slot="timeline-card">
    <CardHeader><CardTitle><h2>{{ t("admin.orders.detail.timeline.title") }}</h2></CardTitle></CardHeader>
    <CardContent>
      <p v-if="entries.length === 0" class="text-muted-foreground text-sm">{{ t("admin.orders.detail.timeline.empty") }}</p>
      <ol v-else class="grid gap-4" data-slot="timeline">
        <li v-for="entry in entries" :key="entry.id" class="grid gap-0.5 border-s-2 ps-3 text-sm" :data-kind="entry.kind">
          <span class="font-medium">{{ title(entry) }}</span>
          <span class="text-muted-foreground text-xs">{{ t("admin.orders.detail.timeline.by", { actor: actor(entry) }) }} · <time :datetime="entry.at">{{ dateTime(entry.at) }}</time></span>
          <span v-if="reason(entry)" class="text-muted-foreground text-xs">{{ t("admin.orders.detail.timeline.reason", { reason: reason(entry) }) }}</span>
        </li>
      </ol>
    </CardContent>
  </Card>
</template>
