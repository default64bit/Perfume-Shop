<script setup lang="ts">
import { IconBell, IconLoader2 } from "@tabler/icons-vue";
import { useIntersectionObserver } from "@vueuse/core";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import AdminInboxItem from "~/components/admin/AdminInboxItem.vue";
import { useAdminInboxList, useInboxMutations } from "~/composables/admin/useAdminInbox";
import { parseInboxUrl, buildInboxUrlQuery, type InboxUrlState } from "~~/shared/utils/inbox-url";
import { attentionTitle } from "~~/shared/utils/attention-message";
import { visibleAttentionTypes } from "~~/shared/utils/inbox-types";
import type { AttentionType } from "~~/shared/constants/notification-catalog";

// The admin's own inbox (admin-notifications spec "Notifications page"): Unread and All tabs and a Type select in
// the URL (written with `replace`), each notification its own card, and further batches of 20 loaded as the
// list is scrolled (a sentinel below the last card, with a Load more button for keyboards). Any admin may open
// it; it needs no permission key.
definePageMeta({});

const ALL_TYPES = "__all__";
const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();
const { session } = useAuthSession();
useHead({ title: () => t("admin.notifications.title") });

const state = computed(() => parseInboxUrl(route.query));
const setState = (next: Partial<InboxUrlState>) => router.replace({ query: buildInboxUrlQuery({ ...state.value, ...next }) });

const types = computed(() => visibleAttentionTypes(session.value?.loggedIn ? (session.value.user?.permissions ?? []) : []));
const typeLabel = (type: AttentionType) => attentionTitle(type, locale.value === "en" ? "en" : "fa");

const list = useAdminInboxList(state);
const { markAllRead } = useInboxMutations();
// A refetch can shift rows between batches, so a notification is shown once, at its first position.
const items = computed(() => {
  const seen = new Set<string>();
  return (list.data.value?.pages ?? []).flatMap((page) => page.items).filter((item) => !seen.has(item.id) && !!seen.add(item.id));
});
const nextPageError = computed(() => list.isFetchNextPageError.value);
const canLoadMore = computed(() => list.hasNextPage.value && !list.isFetchingNextPage.value && !nextPageError.value);

const sentinel = ref<HTMLElement | null>(null);
// The observer's report is only valid for the items it saw: stored with the `items` array, it stops counting the
// moment a batch arrives or the tab changes, so a stale "near" can never trigger a request.
const reportedFor = shallowRef<unknown>(null);
const near = computed(() => reportedFor.value === items.value);
const { pause, resume } = useIntersectionObserver(
  sentinel,
  (entries) => {
    reportedFor.value = entries.some((entry) => entry.isIntersecting) ? items.value : null;
  },
  { rootMargin: "400px" },
);
// Observing again makes the browser report the sentinel's position for the new items, so a tall viewport keeps loading.
watch(items, () => {
  pause();
  resume();
}, { flush: "post" });
watchEffect(() => {
  if (near.value && canLoadMore.value) void list.fetchNextPage();
});
</script>

<template>
  <div class="flex flex-col gap-4">
    <AdminPageHeader :title="t('admin.notifications.title')" :icon="IconBell">
      <template #actions>
        <Button type="button" variant="outline" :disabled="markAllRead.isPending.value" data-slot="inbox-mark-all" @click="markAllRead.mutate()">{{ t("admin.notifications.markAllRead") }}</Button>
      </template>
    </AdminPageHeader>

    <div class="flex flex-wrap items-center justify-between gap-3">
      <Tabs :model-value="state.tab" @update:model-value="(value) => setState({ tab: value === 'all' ? 'all' : 'unread' })">
        <TabsList :aria-label="t('admin.notifications.tabsLabel')">
          <TabsTrigger value="unread">{{ t("admin.notifications.tabs.unread") }}</TabsTrigger>
          <TabsTrigger value="all">{{ t("admin.notifications.tabs.all") }}</TabsTrigger>
        </TabsList>
      </Tabs>
      <Select :model-value="state.type ?? ALL_TYPES" @update:model-value="(value) => setState({ type: value === ALL_TYPES ? undefined : (String(value) as AttentionType) })">
        <SelectTrigger class="w-64 max-w-full" :aria-label="t('admin.notifications.typeLabel')" data-slot="inbox-type">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem :value="ALL_TYPES">{{ t("admin.notifications.allTypes") }}</SelectItem>
          <SelectItem v-for="type in types" :key="type" :value="type">{{ typeLabel(type) }}</SelectItem>
        </SelectContent>
      </Select>
    </div>

    <div v-if="list.isError.value && !list.data.value" role="alert" class="flex flex-col items-start gap-3 rounded-lg border p-4" data-slot="inbox-error">
      <p class="text-sm font-medium">{{ t("admin.notifications.loadError") }}</p>
      <Button type="button" variant="outline" size="sm" @click="list.refetch()">{{ t("admin.shell.retry") }}</Button>
    </div>
    <div v-else-if="list.isPending.value" class="grid gap-2" aria-busy="true" data-slot="inbox-loading">
      <Skeleton v-for="n in 5" :key="n" class="h-16 w-full" />
    </div>
    <div v-else-if="items.length === 0" class="text-muted-foreground rounded-lg border p-10 text-center text-sm" data-slot="inbox-empty">
      {{ state.tab === "unread" ? t("admin.notifications.emptyUnread") : t("admin.notifications.emptyAll") }}
    </div>
    <div v-else class="flex flex-col gap-4" :class="list.isPlaceholderData.value ? 'opacity-60' : undefined">
      <ul class="grid gap-3" data-slot="inbox-list">
        <AdminInboxItem v-for="item in items" :key="item.id" :item="item" variant="card" />
      </ul>
      <div ref="sentinel" class="flex flex-col items-center gap-2 py-2 text-sm" data-slot="inbox-more">
        <p v-if="list.isFetchingNextPage.value" class="text-muted-foreground flex items-center gap-2" role="status" data-slot="inbox-loading-more">
          <IconLoader2 class="size-4 animate-spin" aria-hidden="true" />{{ t("admin.notifications.loadingMore") }}
        </p>
        <div v-else-if="nextPageError" role="alert" class="flex flex-col items-center gap-2" data-slot="inbox-more-error">
          <p class="text-muted-foreground">{{ t("admin.notifications.loadMoreError") }}</p>
          <Button type="button" variant="outline" size="sm" @click="list.fetchNextPage()">{{ t("admin.shell.retry") }}</Button>
        </div>
        <Button v-else-if="list.hasNextPage.value" type="button" variant="outline" size="sm" data-slot="inbox-load-more" @click="list.fetchNextPage()">{{ t("admin.notifications.loadMore") }}</Button>
        <p v-else class="text-muted-foreground" role="status" data-slot="inbox-end">{{ t("admin.notifications.endOfList") }}</p>
      </div>
    </div>
  </div>
</template>
