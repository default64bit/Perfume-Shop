<script setup lang="ts">
import { Badge } from "@/components/ui/badge";
import type { AdminAuditListItem } from "~~/shared/schemas/admin-audit-log";
import { auditActionLabelPath, isKnownAuditAction } from "~~/shared/constants/audit-actions";
import { auditActorName } from "~~/shared/utils/audit-feed";
import { formatTime } from "~~/shared/utils/format-date";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";

// One audit event in the feed (admin-audit-log spec "Event card"): the fallback line (label, actor, change
// count), a footer with the quoted reason and the time, and a dot plus a badge on any outcome but `success`.
// All dynamic text is plain text isolated with <bdi> so mixed-script values cannot reorder the line in RTL.
const props = defineProps<{ event: AdminAuditListItem }>();
const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const known = computed(() => isKnownAuditAction(props.event.action));
const label = computed(() => (isKnownAuditAction(props.event.action) ? t(auditActionLabelPath(props.event.action)) : props.event.action));
const actor = computed(() => {
  const resolved = auditActorName(props.event.actor);
  return resolved.kind === "system" ? { text: t("admin.auditLog.actor.system"), phone: false } : { text: resolved.text, phone: resolved.kind === "phone" };
});
const changes = computed(() => t("admin.auditLog.changes.count", { count: toLocaleDigits(String(props.event.changeCount), digits.value) }, props.event.changeCount));
const time = computed(() => formatTime(props.event.createdAt, digits.value));
const denied = computed(() => props.event.outcome !== "success");
</script>

<template>
  <li class="relative ps-4" data-slot="audit-event" :data-outcome="event.outcome">
    <span class="absolute -start-[5px] top-4 size-2.5 rounded-full" :class="denied ? 'bg-destructive' : 'bg-muted-foreground/50'" data-slot="audit-dot" aria-hidden="true" />
    <article class="grid gap-1.5 rounded-lg border p-3 text-sm">
      <p class="flex flex-wrap items-center gap-x-1.5 gap-y-1">
        <bdi v-if="known" class="font-medium">{{ label }}</bdi>
        <bdi v-else class="font-mono text-xs font-medium" dir="ltr" data-slot="raw-action">{{ label }}</bdi>
        <span class="text-muted-foreground">·</span>
        <bdi class="text-muted-foreground" :dir="actor.phone ? 'ltr' : undefined" data-slot="actor">{{ actor.text }}</bdi>
        <span class="text-muted-foreground">·</span>
        <span class="text-muted-foreground" data-slot="change-count">{{ changes }}</span>
        <Badge v-if="denied" variant="destructive" data-slot="outcome-badge">{{ t(`admin.auditLog.outcome.${event.outcome}`) }}</Badge>
      </p>
      <div class="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <p v-if="event.reason" class="text-muted-foreground min-w-0 flex-1 break-words" data-slot="reason"><bdi>{{ t("admin.auditLog.reason", { reason: event.reason }) }}</bdi></p>
        <time class="text-muted-foreground ms-auto text-xs" :datetime="event.createdAt" data-slot="time">{{ time }}</time>
      </div>
    </article>
  </li>
</template>
