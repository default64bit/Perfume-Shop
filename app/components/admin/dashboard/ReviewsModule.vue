<script setup lang="ts">
import { IconStar } from "@tabler/icons-vue";
import { Skeleton } from "@/components/ui/skeleton";
import AdminRankingStars from "~/components/admin/AdminRankingStars.vue";
import { useAdminDashboardPreferences, useReviewsModule, useSaveModuleRange } from "~/composables/admin/useAdminDashboard";
import { useAdminOrderFormat } from "~/composables/admin/useAdminOrderFormat";
import { dashboardModule, REVIEWS_KEY } from "~~/shared/constants/dashboard-modules";
import type { ModuleRangeKey } from "~~/shared/constants/analytics";
import DashboardModuleCard from "./DashboardModuleCard.vue";
import DashboardRangeMenu from "./DashboardRangeMenu.vue";

// Reviews (admin-dashboard spec "Modules"): the average ranking of the reviews verified in the range, always with its
// count, and the latest 5 low rankings (1–2) among them, each opening that review on the Reviews page.
defineProps<{ index?: number }>();

const { t, num, decimal, date, locale, localePath } = useAdminOrderFormat();
const definition = dashboardModule(REVIEWS_KEY)!;
const preferences = useAdminDashboardPreferences();
const range = computed<ModuleRangeKey>(() => preferences.data.value?.ranges[REVIEWS_KEY] ?? definition.defaultRange!);
const query = useReviewsModule(range);
const save = useSaveModuleRange();
const title = computed(() => t("admin.dashboard.modules.reviews"));
const status = computed<"loading" | "error" | "ready">(() => (query.isError.value ? "error" : query.data.value ? "ready" : "loading"));
const choose = (next: ModuleRangeKey) => save.mutate({ moduleKey: REVIEWS_KEY, range: next });
const nameOf = (name: { fa: string | null; en: string | null }) => (locale.value === "en" ? (name.en ?? name.fa) : (name.fa ?? name.en)) ?? "—";
const target = (id: string) => ({ path: localePath("/admin/reviews"), query: { status: "verified", review: id } });
</script>

<template>
  <DashboardModuleCard
    :module-key="REVIEWS_KEY"
    :title="title"
    :icon="IconStar"
    :status="status"
    :updated-at="query.dataUpdatedAt.value || undefined"
    :refreshing="query.isFetching.value"
    :index="index"
    @refresh="query.refetch()"
  >
    <template #header-actions>
      <DashboardRangeMenu :ranges="definition.ranges" :model-value="range" :module-title="title" @update:model-value="choose" />
    </template>
    <template #skeleton>
      <Skeleton class="h-8 w-1/2" />
      <Skeleton v-for="n in 3" :key="n" class="h-5 w-full" />
    </template>
    <div v-if="query.data.value" :key="range" class="grid gap-4">
      <dl data-slot="reviews-average" class="m-0 flex flex-col gap-0.5">
        <dt class="text-muted-foreground text-xs">{{ t("admin.dashboard.reviews.average") }}</dt>
        <dd class="m-0 flex flex-wrap items-baseline gap-x-2">
          <span data-slot="reviews-average-value" class="text-xl font-semibold tabular-nums">{{ query.data.value.average === null ? "—" : decimal(query.data.value.average) }}</span>
          <span data-slot="reviews-count" class="text-muted-foreground text-xs tabular-nums">{{ query.data.value.average === null ? t("admin.dashboard.reviews.noReviews") : t("admin.dashboard.reviews.count", { n: num(query.data.value.count) }, query.data.value.count) }}</span>
        </dd>
      </dl>
      <div class="border-t pt-4">
        <h3 class="text-muted-foreground m-0 mb-2 text-xs font-normal">{{ t("admin.dashboard.reviews.low") }}</h3>
        <p v-if="query.data.value.lowRankings.length === 0" data-slot="reviews-empty" class="text-muted-foreground m-0 text-sm">{{ t("admin.dashboard.reviews.noLow") }}</p>
        <ul v-else data-slot="reviews-low-list" class="m-0 grid list-none gap-2 p-0">
          <li v-for="review in query.data.value.lowRankings" :key="review.id" data-slot="reviews-low" class="flex items-center gap-3 text-sm">
            <AdminRankingStars :ranking="review.ranking" />
            <NuxtLink :to="target(review.id)" class="min-w-0 flex-1 truncate underline-offset-4 hover:underline">{{ nameOf(review.perfumeName) }}</NuxtLink>
            <span class="text-muted-foreground shrink-0 text-xs tabular-nums">{{ date(review.verifiedAt) }}</span>
          </li>
        </ul>
      </div>
    </div>
    <template #footer-link>
      <NuxtLink :to="localePath('/admin/reviews')" data-slot="reviews-link" class="hover:text-foreground underline-offset-4 hover:underline">{{ t("admin.dashboard.reviews.openReviews") }}</NuxtLink>
    </template>
  </DashboardModuleCard>
</template>
