<script setup lang="ts">
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ADMIN_NAV_ICONS } from "~/components/admin/admin-nav-icons";
import AdminAuditEventCard from "~/components/admin/AdminAuditEventCard.vue";
import { useAdminAuditLog } from "~/composables/admin/useAdminAuditLog";
import { groupAuditByDay } from "~~/shared/utils/audit-feed";
import { formatDate } from "~~/shared/utils/format-date";

// Audit log (admin-audit-log spec): the read-only, newest-first feed of audit events under day headings, 20 per
// page with Previous and Next. The position is the opaque `cursor` query parameter. Filters come later.
definePageMeta({ permission: "view-audit-log" });

const { t, locale } = useI18n();
useHead({ title: () => t("admin.nav.items.auditLog") });
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const route = useRoute();
const router = useRouter();
const cursor = computed(() => (typeof route.query.cursor === "string" && route.query.cursor ? route.query.cursor : undefined));
const query = useAdminAuditLog(cursor);
const page = computed(() => query.data.value);
const days = computed(() => groupAuditByDay(page.value?.items ?? []));
const loading = computed(() => query.isFetching.value);

// A cursor that leads nowhere (garbage, or the server restarted at the newest events) leaves no Previous
// page: drop it from the URL so the address names the newest page.
watch(
  () => [page.value, query.isPlaceholderData.value, cursor.value] as const,
  ([data, placeholder, current]) => {
    if (data && !placeholder && current && data.previousCursor === null) router.replace({ query: { ...route.query, cursor: undefined } });
  },
  { immediate: true },
);

const heading = ref<HTMLElement | null>(null);
const pendingFocus = ref(false);
async function go(next: string | null | undefined) {
  if (!next || loading.value) return;
  pendingFocus.value = true;
  await router.push({ query: { ...route.query, cursor: next } });
}
// Once the new page is in, scroll to the feed top and move focus to the feed heading.
watch(
  () => [page.value, query.isFetching.value] as const,
  async ([, fetching]) => {
    if (!pendingFocus.value || fetching) return;
    pendingFocus.value = false;
    await nextTick();
    heading.value?.scrollIntoView({ block: "start" });
    heading.value?.focus({ preventScroll: true });
  },
);
</script>

<template>
  <AdminPageHeader :title="t('admin.nav.items.auditLog')" :icon="ADMIN_NAV_ICONS['audit-log']">
    <div class="mx-auto grid w-full max-w-3xl gap-4" :aria-busy="loading">
      <h2 ref="heading" tabindex="-1" class="sr-only" data-slot="audit-feed-heading">{{ t("admin.auditLog.feedLabel") }}</h2>
      <div v-if="query.isError.value && !page" class="grid justify-items-start gap-2 rounded-lg border p-4 text-sm" role="alert">
        <p>{{ t("admin.auditLog.loadError") }}</p>
        <Button type="button" variant="outline" size="sm" @click="query.refetch()">{{ t("admin.auditLog.retry") }}</Button>
      </div>
      <ul v-else-if="!page" class="grid gap-3" data-slot="audit-skeleton">
        <li v-for="n in 5" :key="n" class="grid gap-2 rounded-lg border p-3"><Skeleton class="h-4 w-3/4" /><Skeleton class="h-3 w-1/3" /></li>
      </ul>
      <p v-else-if="!days.length" class="text-muted-foreground text-sm" data-slot="audit-empty">{{ t("admin.auditLog.empty") }}</p>
      <template v-else>
        <section v-for="day in days" :key="day.day" class="grid gap-2" data-slot="audit-day">
          <h3 class="text-muted-foreground text-sm font-medium">{{ formatDate(day.at, digits) }}</h3>
          <ol class="grid gap-2 border-s" :aria-label="t('admin.auditLog.feedLabel')">
            <AdminAuditEventCard v-for="item in day.items" :key="item.id" :event="item" :targets="page.targets" />
          </ol>
        </section>
        <nav class="flex items-center justify-between gap-2" :aria-label="t('admin.auditLog.navLabel')" data-slot="audit-pager">
          <Button type="button" variant="outline" size="sm" data-slot="audit-previous" :disabled="!page.previousCursor || loading" @click="go(page.previousCursor)">{{ t("admin.auditLog.previous") }}</Button>
          <Button type="button" variant="outline" size="sm" data-slot="audit-next" :disabled="!page.nextCursor || loading" @click="go(page.nextCursor)">{{ t("admin.auditLog.next") }}</Button>
        </nav>
      </template>
    </div>
  </AdminPageHeader>
</template>
