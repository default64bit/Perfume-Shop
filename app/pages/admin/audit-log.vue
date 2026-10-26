<script setup lang="ts">
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ADMIN_NAV_ICONS } from "~/components/admin/admin-nav-icons";
import AdminAuditEventCard from "~/components/admin/AdminAuditEventCard.vue";
import { useAdminAuditLog } from "~/composables/admin/useAdminAuditLog";
import { groupAuditByDay } from "~~/shared/utils/audit-feed";
import { formatDate } from "~~/shared/utils/format-date";

// Audit log (admin-audit-log spec): the read-only, newest-first feed of audit events under day headings.
// This slice shows the newest 20; filters, paging and the Details panel come later.
definePageMeta({ permission: "view-audit-log" });

const { t, locale } = useI18n();
useHead({ title: () => t("admin.nav.items.auditLog") });
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const query = useAdminAuditLog();
const days = computed(() => groupAuditByDay(query.data.value?.items ?? []));
</script>

<template>
  <AdminPageHeader :title="t('admin.nav.items.auditLog')" :icon="ADMIN_NAV_ICONS['audit-log']">
    <div class="mx-auto grid w-full max-w-3xl gap-4" :aria-busy="!query.data.value && !query.isError.value">
      <div v-if="query.isError.value && !query.data.value" class="grid justify-items-start gap-2 rounded-lg border p-4 text-sm" role="alert">
        <p>{{ t("admin.auditLog.loadError") }}</p>
        <Button type="button" variant="outline" size="sm" @click="query.refetch()">{{ t("admin.auditLog.retry") }}</Button>
      </div>
      <ul v-else-if="!query.data.value" class="grid gap-3" data-slot="audit-skeleton" :aria-label="t('admin.auditLog.feedLabel')">
        <li v-for="n in 5" :key="n" class="grid gap-2 rounded-lg border p-3"><Skeleton class="h-4 w-3/4" /><Skeleton class="h-3 w-1/3" /></li>
      </ul>
      <p v-else-if="!days.length" class="text-muted-foreground text-sm" data-slot="audit-empty">{{ t("admin.auditLog.empty") }}</p>
      <template v-else>
        <section v-for="day in days" :key="day.day" class="grid gap-2" data-slot="audit-day">
          <h2 class="text-muted-foreground text-sm font-medium">{{ formatDate(day.at, digits) }}</h2>
          <ol class="grid gap-2 border-s" :aria-label="t('admin.auditLog.feedLabel')">
            <AdminAuditEventCard v-for="item in day.items" :key="item.id" :event="item" />
          </ol>
        </section>
      </template>
    </div>
  </AdminPageHeader>
</template>
