<script setup lang="ts">
import { useDebounceFn } from "@vueuse/core";
import { h, resolveComponent } from "vue";
import type { ColumnDef } from "@tanstack/vue-table";
import { toast } from "vue-sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable, DataTableEmpty, type DataTableFeatures } from "@/components/ui/data-table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import AdminAnalyticsStrip from "~/components/admin/AdminAnalyticsStrip.vue";
import { ADMIN_NAV_ICONS } from "~/components/admin/admin-nav-icons";
import AdminRankingStars from "~/components/admin/AdminRankingStars.vue";
import AdminReviewReasonDialog from "~/components/admin/AdminReviewReasonDialog.vue";
import AdminReviewRowActions from "~/components/admin/AdminReviewRowActions.vue";
import AdminReviewSheet from "~/components/admin/AdminReviewSheet.vue";
import AdminSearchInput from "~/components/admin/AdminSearchInput.vue";
import { useAdminReview, useAdminReviewsList, useReviewModeration } from "~/composables/admin/useAdminReviews";
import { REVIEW_STATUSES } from "~~/shared/constants/database-enums";
import { ADMIN_PAGE_SIZE } from "~~/shared/schemas/admin-list";
import type { AdminReviewItem } from "~~/shared/schemas/admin-reviews";
import { parseApiError } from "~~/shared/utils/api-error-client";
import { formatDate } from "~~/shared/utils/format-date";
import { formatPhoneForDisplay, toLocaleDigits } from "~~/shared/utils/locale-digits";
import { localizedPath } from "~~/shared/utils/locale-path";
import { reviewActionsFor, type ReviewAction } from "~~/shared/utils/review-actions";
import { buildReviewListUrlQuery, parseReviewListUrl, type ReviewListState } from "~~/shared/utils/review-list-url";

// The admin Reviews page (admin-reviews spec): the moderation queue with its status tabs, search and
// Ranking filter in the URL, Previous/Next pages, and the review Sheet, which a `review` parameter
// opens directly. Moderation actions come with their own slice.
definePageMeta({ permission: "moderate-reviews" });

const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();
useHead({ title: () => t("admin.nav.items.reviews") });

const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const localePath = (path: string) => localizedPath(path, digits.value);

// The URL is the single source of the page state; every change replaces the history entry.
const state = computed(() => parseReviewListUrl(route.query));
const hasFilters = computed(() => Boolean(state.value.q || state.value.ranking));
const replaceState = (next: ReviewListState) => router.replace({ query: buildReviewListUrlQuery(next) });
/** A change of tab, search or filter starts from page 1 and closes the Sheet. */
const setState = (next: Partial<ReviewListState>) => replaceState({ ...state.value, page: 1, review: undefined, ...next });
const clearFilters = () => replaceState({ status: state.value.status, page: 1 });
// "Pending" applies the pending queue, whatever search or filter was set before.
const selectFigure = (key: string) => {
  if (key === "pending") replaceState({ ...parseReviewListUrl({}), status: "pending" });
};

const searchText = ref(state.value.q ?? "");
watch(() => state.value.q, (value) => (searchText.value = value ?? ""));
const applySearch = useDebounceFn((value: string) => setState({ q: value.trim() || undefined }), 300);
watch(searchText, (value) => {
  if (value.trim() !== (state.value.q ?? "")) applySearch(value);
});

const list = useAdminReviewsList(state);
const total = computed(() => list.data.value?.total ?? 0);
const pendingCount = computed(() => list.data.value?.pendingCount);
// A page past the end moves to the last page (the server answers 200 with no rows).
watch(
  () => list.data.value,
  (data) => {
    if (data && data.items.length === 0 && data.total > 0 && state.value.page > 1) replaceState({ ...state.value, page: Math.ceil(data.total / ADMIN_PAGE_SIZE) });
  },
);

const tabLabel = (status: (typeof REVIEW_STATUSES)[number]) =>
  status === "pending" && pendingCount.value
    ? `${t("admin.reviews.tabs.pending")} (${toLocaleDigits(String(pendingCount.value), digits.value)})`
    : t(`admin.reviews.tabs.${status}`);

const ALL = "all";

// --- the Sheet -------------------------------------------------------------------------------
// Kept until the close animation ends, so the content does not blank while the Sheet slides out.
const shownId = ref(state.value.review);
watch(() => state.value.review, (id) => id && (shownId.value = id));
const sheetOpen = computed(() => Boolean(state.value.review));
const fromList = computed(() => list.data.value?.items.find((item) => item.id === shownId.value) ?? null);
// A deep-linked review that is not on the current page is loaded by id.
const single = useAdminReview(shownId, computed(() => sheetOpen.value && !fromList.value));
const sheetReview = computed<AdminReviewItem | null>(() => fromList.value ?? single.data.value ?? null);
const sheetMissing = computed(() => !fromList.value && single.isError.value && parseApiError(single.error.value).status === 404);
const sheetFailed = computed(() => !fromList.value && single.isError.value && !sheetMissing.value);
const sheetLoading = computed(() => !sheetReview.value && !sheetMissing.value && !sheetFailed.value);

const openReview = (id: string) => replaceState({ ...state.value, review: id });
const closeReview = () => replaceState({ ...state.value, review: undefined });
// Focus returns to the row's actions button that opened the Sheet.
function returnFocus(event: Event) {
  if (!shownId.value) return;
  // A row with no actions menu is focused itself.
  let target = document.querySelector<HTMLElement>(`[data-review-actions="${shownId.value}"]`);
  if (!target) {
    target = document.querySelector<HTMLElement>(`[data-review-row="${shownId.value}"]`)?.closest("tr") ?? null;
    target?.setAttribute("tabindex", "-1");
  }
  if (!target) return;
  event.preventDefault();
  target.focus();
}

// --- moderation ------------------------------------------------------------------------------
// Verify is one click. Reject and Hide ask for a reason in a dialog that is the confirmation. Every
// success refetches the lists, the Pending count and the menu badge (see `useReviewModeration`).
const moderation = useReviewModeration();
const busyId = ref<string | null>(null);
const reasonAction = ref<{ id: string; action: "reject" | "hide" } | null>(null);
const reasonOpen = ref(false);
const reasonDialogAction = computed(() => reasonAction.value?.action ?? "reject");

function startAction(review: AdminReviewItem, action: ReviewAction) {
  if (action === "verify") void runAction(review.id, "verify");
  else {
    reasonAction.value = { id: review.id, action };
    reasonOpen.value = true;
  }
}
async function runAction(id: string, action: ReviewAction, reason?: string) {
  busyId.value = id;
  try {
    await moderation.mutateAsync({ id, action, reason });
    toast.success(t(`admin.reviews.toast.${action}`), { description: t("admin.reviews.toast.publicNote") });
    reasonOpen.value = false;
    // The review has left the tab; close its Sheet when the action came from it.
    if (state.value.review === id) closeReview();
  } catch (error) {
    const parsed = parseApiError(error);
    if (parsed.status === 409) {
      toast.error(t("admin.reviews.toast.alreadyModerated"));
      reasonOpen.value = false;
    } else if (parsed.status !== 401 && parsed.status !== 403) toast.error(t("admin.reviews.toast.failed"));
  } finally {
    busyId.value = null;
  }
}
const confirmReason = (reason: string) => reasonAction.value && runAction(reasonAction.value.id, reasonAction.value.action, reason);
const sheetBusy = computed(() => Boolean(busyId.value) && busyId.value === shownId.value);

// --- the table -------------------------------------------------------------------------------
const NuxtLink = resolveComponent("NuxtLink");
const stop = (event: Event) => event.stopPropagation();
const perfumeName = (review: AdminReviewItem) => {
  const { fa, en } = review.perfume.name;
  return (locale.value === "en" ? (en ?? fa) : (fa ?? en)) ?? t("admin.reviews.perfume.untitled");
};
const authorName = (review: AdminReviewItem) => [review.author.givenName, review.author.familyName].filter(Boolean).join(" ") || t("admin.reviews.author.noName");
const moderated = computed(() => state.value.status !== "pending");
const withReason = computed(() => state.value.status === "rejected" || state.value.status === "hidden");

const columns = computed<ColumnDef<DataTableFeatures, AdminReviewItem>[]>(() => {
  const cols: ColumnDef<DataTableFeatures, AdminReviewItem>[] = [
    {
      id: "perfume",
      header: t("admin.reviews.columns.perfume"),
      cell: ({ row }) => {
        const review = row.original;
        return h("div", { class: "flex flex-wrap items-center gap-2", "data-review-row": review.id }, [
          h(NuxtLink, { to: localePath(`/admin/products/${review.perfume.id}`), class: "font-medium hover:underline", onClick: stop }, () => perfumeName(review)),
          review.perfume.status !== "published" ? h(Badge, { variant: "outline" }, () => t(`admin.reviews.perfume.${review.perfume.status}`)) : null,
        ]);
      },
    },
    {
      id: "author",
      header: t("admin.reviews.columns.author"),
      cell: ({ row }) => {
        const review = row.original;
        return h("div", { class: "grid gap-0.5" }, [
          h("span", { class: "flex flex-wrap items-center gap-2" }, [h("span", { class: "font-medium" }, authorName(review)), review.author.disabled ? h(Badge, { variant: "secondary" }, () => t("admin.reviews.author.disabled")) : null]),
          h("span", { class: "text-muted-foreground text-xs", dir: "ltr" }, formatPhoneForDisplay(review.author.phoneE164, digits.value)),
        ]);
      },
    },
    { id: "ranking", header: t("admin.reviews.columns.ranking"), cell: ({ row }) => h(AdminRankingStars, { ranking: row.original.ranking }) },
    { id: "text", header: t("admin.reviews.columns.text"), cell: ({ row }) => h("p", { class: "line-clamp-2 max-w-72 min-w-48 break-words whitespace-normal" }, row.original.body) },
    { id: "buyer", header: t("admin.reviews.columns.buyer"), cell: ({ row }) => (row.original.buyer ? h(Badge, { variant: "default" }, () => t("admin.reviews.buyer")) : null) },
    { id: "submitted", header: t("admin.reviews.columns.submitted"), cell: ({ row }) => formatDate(row.original.createdAt, digits.value) },
  ];
  if (moderated.value) {
    cols.push({
      id: "moderated",
      header: t("admin.reviews.columns.moderated"),
      cell: ({ row }) => {
        const review = row.original;
        const when = review.moderatedAt ? formatDate(review.moderatedAt, digits.value) : "—";
        return h("div", { class: "grid gap-0.5" }, [h("span", when), review.moderator ? h("span", { class: "text-muted-foreground text-xs" }, review.moderator.name ?? t("admin.reviews.author.noName")) : null]);
      },
    });
  }
  if (withReason.value) {
    cols.push({ id: "reason", header: t("admin.reviews.columns.reason"), cell: ({ row }) => h("p", { class: "line-clamp-1 max-w-56 break-words whitespace-normal" }, row.original.moderationReason ?? "—") });
  }
  cols.push({
    id: "actions",
    header: () => h("span", { class: "sr-only" }, t("admin.reviews.columns.actions")),
    cell: ({ row }) => {
      const review = row.original;
      const actions = reviewActionsFor(review);
      // No menu when no action applies; the row itself still opens the Sheet.
      if (actions.length === 0) return null;
      return h(AdminReviewRowActions, {
        reviewId: review.id,
        perfumeName: perfumeName(review),
        actions,
        busy: busyId.value === review.id,
        onOpen: () => openReview(review.id),
        onAction: (action: ReviewAction) => startAction(review, action),
      });
    },
  });
  return cols;
});
</script>

<template>
  <div class="flex flex-col gap-4">
    <AdminPageHeader :title="t('admin.nav.items.reviews')" :icon="ADMIN_NAV_ICONS.reviews" />
    <AdminAnalyticsStrip strip-key="reviews" :selectable="['pending']" @select="selectFigure" />

    <Tabs :model-value="state.status" class="gap-4" @update:model-value="(value) => setState({ status: String(value) as ReviewListState['status'] })">
      <div class="overflow-x-auto">
        <TabsList :aria-label="t('admin.reviews.tabsLabel')">
          <TabsTrigger v-for="status in REVIEW_STATUSES" :key="status" :value="status">{{ tabLabel(status) }}</TabsTrigger>
        </TabsList>
      </div>

      <div class="flex w-full flex-wrap items-center gap-2" role="search">
        <AdminSearchInput v-model="searchText" class="max-w-xs min-w-48 flex-1" :aria-label="t('admin.reviews.searchLabel')" :placeholder="t('admin.reviews.searchPlaceholder')" />
        <Select :model-value="state.ranking ? String(state.ranking) : ALL" @update:model-value="(value) => setState({ ranking: value === ALL ? undefined : Number(value) })">
          <SelectTrigger class="w-44" :aria-label="t('admin.reviews.filters.ranking')"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem :value="ALL">{{ t("admin.reviews.filters.anyRanking") }}</SelectItem>
            <SelectItem v-for="n in 5" :key="n" :value="String(n)">{{ t("admin.reviews.stars", { n: toLocaleDigits(String(n), digits) }) }}</SelectItem>
          </SelectContent>
        </Select>
        <Button v-if="hasFilters" type="button" variant="ghost" @click="clearFilters">{{ t("admin.reviews.clearFilters") }}</Button>
      </div>

      <TabsContent :value="state.status" class="flex flex-col gap-4">
        <div v-if="list.isError.value && !list.data.value" role="alert" class="flex flex-col items-start gap-3 rounded-lg border p-4">
          <p class="text-sm font-medium">{{ t("admin.reviews.loadError") }}</p>
          <Button type="button" variant="outline" size="sm" @click="list.refetch()">{{ t("admin.shell.retry") }}</Button>
        </div>
        <div v-else-if="list.isPending.value" class="grid gap-2" data-slot="list-loading" aria-busy="true">
          <Skeleton v-for="n in 5" :key="n" class="h-14 w-full" />
        </div>
        <div v-else class="overflow-x-auto" :class="list.isPlaceholderData.value ? 'opacity-60' : undefined">
          <DataTable
            :columns="columns"
            :data="list.data.value?.items ?? []"
            :row-count="total"
            :page-size="ADMIN_PAGE_SIZE"
            :page="state.page"
            clickable-rows
            @row-click="(row: AdminReviewItem) => openReview(row.id)"
            @update:page="(next: number) => replaceState({ ...state, page: next, review: undefined })"
          >
            <template #empty>
              <DataTableEmpty v-if="hasFilters" :title="t('admin.reviews.noResults.title')" :description="t('admin.reviews.noResults.description')">
                <Button type="button" variant="outline" @click="clearFilters">{{ t("admin.reviews.clearFilters") }}</Button>
              </DataTableEmpty>
              <DataTableEmpty v-else :title="t(`admin.reviews.empty.${state.status}`)" description="" />
            </template>
          </DataTable>
        </div>
      </TabsContent>
    </Tabs>

    <AdminReviewSheet
      :open="sheetOpen"
      :review="sheetReview"
      :loading="sheetLoading"
      :missing="sheetMissing"
      :failed="sheetFailed"
      :busy="sheetBusy"
      @action="(action: ReviewAction) => sheetReview && startAction(sheetReview, action)"
      @close="closeReview"
      @retry="single.refetch()"
      @close-auto-focus="returnFocus"
    />

    <AdminReviewReasonDialog v-model:open="reasonOpen" :action="reasonDialogAction" :pending="moderation.isPending.value" @confirm="confirmReason" />
  </div>
</template>
