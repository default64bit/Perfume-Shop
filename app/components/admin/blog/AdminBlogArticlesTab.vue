<script setup lang="ts">
import { IconCircle, IconPhoto, IconPlus } from "@tabler/icons-vue";
import { useDebounceFn } from "@vueuse/core";
import { h, resolveComponent } from "vue";
import { toast } from "vue-sonner";
import type { ColumnDef } from "@tanstack/vue-table";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable, DataTableEmpty, type DataTableFeatures } from "@/components/ui/data-table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { ADMIN_NAV_ICONS } from "~/components/admin/admin-nav-icons";
import AdminCardList from "~/components/admin/AdminCardList.vue";
import AdminEmptyState from "~/components/admin/AdminEmptyState.vue";
import AdminRowCard from "~/components/admin/AdminRowCard.vue";
import AdminSearchInput from "~/components/admin/AdminSearchInput.vue";
import AdminViewSwitch from "~/components/admin/AdminViewSwitch.vue";
import type { AdminCardFact, AdminListView } from "~/components/admin/admin-list-view";
import AdminBlogArticleRowActions from "~/components/admin/blog/AdminBlogArticleRowActions.vue";
import {
  useAdminBlogArticleListMutations,
  useAdminBlogArticlesList,
} from "~/composables/admin/blog/useAdminBlogArticles";
import { useAdminBlogCategoryOptions } from "~/composables/admin/blog/useAdminBlogCategories";
import {
  ADMIN_BLOG_STATUS_FILTERS,
  type AdminBlogArticleListRow,
  type AdminBlogStatusFilter,
} from "~~/shared/schemas/admin-blog";
import { ADMIN_PAGE_SIZE } from "~~/shared/schemas/admin-list";
import {
  buildAdminBlogArticlesUrlQuery,
  parseAdminBlogArticlesUrl,
  type AdminBlogArticlesUrlState,
} from "~~/shared/utils/admin-blog-list-url";
import { parseApiError } from "~~/shared/utils/api-error-client";
import { formatDate } from "~~/shared/utils/format-date";
import { localizedPath } from "~~/shared/utils/locale-path";

const props = defineProps<{ active: boolean }>();

const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();

const digitLocale = computed(() => (locale.value === "en" ? "en" : "fa"));
const localePath = (path: string) => localizedPath(path, digitLocale.value);

// View toggle is held in page memory only (never in URL or storage, ADR-0033).
const view = ref<AdminListView>("table");

const state = computed<AdminBlogArticlesUrlState>(() =>
  props.active ? parseAdminBlogArticlesUrl(route.query) : { status: "all", page: 1 },
);
const hasFilters = computed(() => Boolean(state.value.q || state.value.category || state.value.status !== "all"));

const setState = (next: Partial<AdminBlogArticlesUrlState>) => {
  if (!props.active) return;
  return router.replace({ query: buildAdminBlogArticlesUrlQuery({ ...state.value, page: 1, ...next }) });
};

const searchText = ref(state.value.q ?? "");
watch(
  () => state.value.q,
  (value) => {
    searchText.value = value ?? "";
  },
);
const applySearch = useDebounceFn((value: string) => {
  if (!props.active) return;
  setState({ q: value.trim() || undefined });
}, 300);
watch(searchText, (value) => {
  if (!props.active) return;
  if (value.trim() !== (state.value.q ?? "")) applySearch(value);
});

const list = useAdminBlogArticlesList(state);
const categoryOptions = useAdminBlogCategoryOptions();
const total = computed(() => list.data.value?.total ?? 0);
const hasCategories = computed(() => list.data.value?.hasCategories ?? true);
const isEmpty = computed(() => Boolean(list.data.value) && total.value === 0 && !hasFilters.value);

watch(
  () => list.data.value,
  (data) => {
    if (props.active && data && data.items.length === 0 && data.total > 0 && state.value.page > 1) {
      setState({ page: Math.ceil(data.total / ADMIN_PAGE_SIZE) });
    }
  },
);

const ALL_CATEGORIES = "all";
// i18n keys follow the lowerCamel convention, so the snake_case filter values map to camelCase keys.
const STATUS_LABEL_KEYS: Record<AdminBlogStatusFilter, string> = {
  all: "all",
  published: "published",
  draft: "draft",
  fa_published: "faPublished",
  en_published: "enPublished",
  missing_translation: "missingTranslation",
};
const categoryLabel = (category: { nameFa: string; nameEn: string }) =>
  locale.value === "en" ? category.nameEn : category.nameFa;

const displayTitle = (article: AdminBlogArticleListRow): { text: string; note: string } => {
  const preferred = locale.value === "en" ? article.titleEn : article.titleFa;
  if (preferred) return { text: preferred, note: "" };
  const sibling = locale.value === "en" ? article.titleFa : article.titleEn;
  if (sibling) {
    return {
      text: sibling,
      note: locale.value === "en" ? t("admin.blog.articles.titleFallback.noEn") : t("admin.blog.articles.titleFallback.noFa"),
    };
  }
  return { text: t("admin.blog.articles.titleFallback.untitled"), note: "" };
};

const editPath = (article: AdminBlogArticleListRow) => localePath(`/admin/blog/${article.id}`);
const newArticlePath = computed(() => localePath("/admin/blog/new"));
const categoriesTabPath = computed(() => ({ path: localePath("/admin/blog"), query: { tab: "categories" } }));

const statusBadgeVariant = (status: "draft" | "published") => (status === "published" ? "default" : "secondary");

// Delete confirmation dialog state
const { remove } = useAdminBlogArticleListMutations();
const deleting = ref<AdminBlogArticleListRow | null>(null);
const deleteOpen = ref(false);

const askDelete = (article: AdminBlogArticleListRow) => {
  deleting.value = article;
  deleteOpen.value = true;
};

const deleteWarningKey = computed(() => {
  const article = deleting.value;
  if (!article) return "draftOnly";
  const fa = article.statusFa === "published";
  const en = article.statusEn === "published";
  if (fa && en) return "liveBoth";
  if (fa) return "liveFa";
  if (en) return "liveEn";
  return "draftOnly";
});

async function confirmDelete() {
  const article = deleting.value;
  if (!article) return;
  try {
    await remove.mutateAsync(article.id);
    toast.success(t("admin.blog.articles.toast.deleted"));
  } catch (error) {
    const parsed = parseApiError(error);
    if (parsed.status !== 401 && parsed.status !== 403) {
      toast.error(t("admin.blog.articles.toast.deleteFailed"));
    }
  } finally {
    deleting.value = null;
  }
}

const NuxtLink = resolveComponent("NuxtLink");

const columns = computed<ColumnDef<DataTableFeatures, AdminBlogArticleListRow>[]>(() => [
  {
    id: "article",
    header: t("admin.blog.articles.columns.article"),
    cell: ({ row }) => {
      const article = row.original;
      const { text, note } = displayTitle(article);
      const thumb = article.coverUrl
        ? h("img", {
            src: article.coverUrl,
            alt: "",
            class: "bg-muted size-10 shrink-0 rounded-md object-cover",
            loading: "lazy",
          })
        : h(
            "div",
            {
              class: "bg-muted text-muted-foreground flex size-10 shrink-0 items-center justify-center rounded-md",
              "aria-hidden": "true",
            },
            [h(IconPhoto, { class: "size-4", "aria-hidden": "true" })],
          );

      return h("div", { class: "flex min-w-0 items-center gap-3" }, [
        thumb,
        h("div", { class: "grid min-w-0 gap-0.5" }, [
          h(NuxtLink, { to: editPath(article), class: "truncate font-medium hover:underline" }, () => text),
          note ? h("span", { class: "text-muted-foreground text-xs" }, note) : null,
          article.slug
            ? h("span", { dir: "ltr", class: "text-muted-foreground truncate font-mono text-xs" }, article.slug)
            : h("span", { class: "text-muted-foreground text-xs italic" }, t("admin.blog.articles.noSlug")),
        ]),
      ]);
    },
  },
  {
    id: "category",
    header: t("admin.blog.articles.columns.category"),
    cell: ({ row }) =>
      row.original.category
        ? h(Badge, { variant: "outline" }, () => categoryLabel(row.original.category!))
        : h("span", { class: "text-muted-foreground text-sm" }, t("admin.blog.articles.uncategorized")),
  },
  {
    id: "statusFa",
    header: t("admin.blog.articles.columns.statusFa"),
    cell: ({ row }) =>
      h(Badge, { variant: statusBadgeVariant(row.original.statusFa), "data-slot": "status-fa" }, () =>
        t(`admin.blog.status.${row.original.statusFa}`),
      ),
  },
  {
    id: "statusEn",
    header: t("admin.blog.articles.columns.statusEn"),
    cell: ({ row }) =>
      h(Badge, { variant: statusBadgeVariant(row.original.statusEn), "data-slot": "status-en" }, () =>
        t(`admin.blog.status.${row.original.statusEn}`),
      ),
  },
  {
    id: "updated",
    header: t("admin.blog.articles.columns.updated"),
    cell: ({ row }) => formatDate(row.original.updatedAt, digitLocale.value),
  },
  {
    id: "actions",
    header: t("admin.blog.articles.columns.actions"),
    cell: ({ row }) =>
      h(AdminBlogArticleRowActions, {
        article: row.original,
        title: displayTitle(row.original).text,
        onEdit: () => navigateTo(editPath(row.original)),
        onDelete: () => askDelete(row.original),
      }),
  },
]);

const cardFacts = (article: AdminBlogArticleListRow): AdminCardFact[] => [
  {
    label: t("admin.blog.articles.columns.slug"),
    value: article.slug ?? t("admin.blog.articles.noSlug"),
    ltr: Boolean(article.slug),
  },
  {
    label: t("admin.blog.articles.columns.updated"),
    value: formatDate(article.updatedAt, digitLocale.value),
  },
];
</script>

<template>
  <div class="flex flex-col gap-4" data-slot="blog-articles-tab">
    <div v-if="!isEmpty" class="flex w-full flex-wrap items-center gap-2" role="search">
      <AdminSearchInput
        v-model="searchText"
        class="max-w-xs min-w-48 flex-1"
        :aria-label="t('admin.blog.articles.searchLabel')"
        :placeholder="t('admin.blog.articles.searchPlaceholder')"
      />
      <Select
        :model-value="state.category ?? ALL_CATEGORIES"
        @update:model-value="(value) => setState({ category: value === ALL_CATEGORIES ? undefined : String(value) })"
      >
        <SelectTrigger class="w-44" :aria-label="t('admin.blog.articles.filters.category')">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem :value="ALL_CATEGORIES">{{ t("admin.blog.articles.filters.allCategories") }}</SelectItem>
          <SelectItem v-for="cat in categoryOptions.data.value ?? []" :key="cat.id" :value="cat.id">
            {{ categoryLabel(cat) }}
          </SelectItem>
        </SelectContent>
      </Select>
      <Select
        :model-value="state.status"
        @update:model-value="(value) => setState({ status: String(value) as AdminBlogStatusFilter })"
      >
        <SelectTrigger class="w-44" :aria-label="t('admin.blog.articles.filters.status')">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem v-for="statusKey in ADMIN_BLOG_STATUS_FILTERS" :key="statusKey" :value="statusKey">
            {{ t(`admin.blog.articles.filters.statuses.${STATUS_LABEL_KEYS[statusKey]}`) }}
          </SelectItem>
        </SelectContent>
      </Select>
      <Button v-if="hasFilters" type="button" variant="ghost" @click="router.replace({ query: {} })">
        {{ t("admin.blog.articles.clearFilters") }}
      </Button>
      <AdminViewSwitch v-model="view" />
    </div>

    <div v-if="list.isError.value && !list.data.value" role="alert" class="flex flex-col items-start gap-3 rounded-lg border p-4">
      <p class="text-sm font-medium">{{ t("admin.blog.articles.loadError") }}</p>
      <Button type="button" variant="outline" size="sm" @click="list.refetch()">{{ t("admin.shell.retry") }}</Button>
    </div>

    <div v-else-if="list.isPending.value" class="grid gap-2" data-slot="list-loading" aria-busy="true">
      <Skeleton v-for="n in 5" :key="n" class="h-14 w-full" />
    </div>

    <AdminEmptyState
      v-else-if="isEmpty"
      :icon="ADMIN_NAV_ICONS.blog"
      :title="t('admin.blog.articles.empty.title')"
      :description="t('admin.blog.articles.empty.description')"
    >
      <section
        v-if="!hasCategories"
        data-slot="setup-checklist"
        :aria-label="t('admin.blog.articles.setup.title')"
        class="grid gap-2"
      >
        <h3 class="text-sm font-medium">{{ t("admin.blog.articles.setup.title") }}</h3>
        <p class="text-muted-foreground text-xs">{{ t("admin.blog.articles.setup.description") }}</p>
        <ul class="mt-1 grid gap-2">
          <li class="flex items-center gap-3 rounded-lg border p-2.5" data-met="false">
            <IconCircle class="text-muted-foreground size-5 shrink-0" aria-hidden="true" />
            <div class="min-w-0 flex-1 text-sm">
              <span class="font-medium">{{ t("admin.blog.articles.setup.createCategory") }}</span>
            </div>
            <Button as-child size="sm" variant="default">
              <NuxtLink :to="categoriesTabPath">{{ t("admin.blog.articles.setup.goCategories") }}</NuxtLink>
            </Button>
          </li>
        </ul>
      </section>
      <template #actions>
        <Button as-child :variant="hasCategories ? 'default' : 'outline'">
          <NuxtLink :to="newArticlePath">
            <IconPlus aria-hidden="true" />{{ t("admin.blog.articles.newButton") }}
          </NuxtLink>
        </Button>
      </template>
    </AdminEmptyState>

    <div
      v-else-if="view === 'table'"
      class="overflow-x-auto"
      :class="list.isPlaceholderData.value ? 'opacity-60' : undefined"
    >
      <DataTable
        :columns="columns"
        :data="list.data.value?.items ?? []"
        :row-count="total"
        :page-size="ADMIN_PAGE_SIZE"
        :page="state.page"
        @update:page="(next: number) => setState({ page: next })"
      >
        <template #empty>
          <DataTableEmpty
            :title="t('admin.blog.articles.noResults.title')"
            :description="t('admin.blog.articles.noResults.description')"
          >
            <Button type="button" variant="outline" @click="router.replace({ query: {} })">
              {{ t("admin.blog.articles.clearFilters") }}
            </Button>
          </DataTableEmpty>
        </template>
      </DataTable>
    </div>

    <div v-else :class="list.isPlaceholderData.value ? 'opacity-60' : undefined">
      <AdminCardList
        :items="list.data.value?.items ?? []"
        :total="total"
        :page-size="ADMIN_PAGE_SIZE"
        :page="state.page"
        layout="rows"
        :label="t('admin.blog.tabs.articles')"
        @update:page="(next: number) => setState({ page: next })"
      >
        <template #default="{ item }">
          <AdminRowCard
            :title="displayTitle(item).text"
            :subtitle="displayTitle(item).note || undefined"
            :facts="cardFacts(item)"
          >
            <template #media>
              <img v-if="item.coverUrl" :src="item.coverUrl" alt="" class="size-full object-cover" loading="lazy" >
              <IconPhoto v-else class="text-muted-foreground size-5" aria-hidden="true" />
            </template>
            <template #badges>
              <Badge v-if="item.category" variant="outline">{{ categoryLabel(item.category) }}</Badge>
              <Badge v-else variant="outline" class="text-muted-foreground">{{ t("admin.blog.articles.uncategorized") }}</Badge>
              <Badge :variant="statusBadgeVariant(item.statusFa)" data-slot="status-fa">
                {{ t("admin.blog.articles.localePrefix.fa") }}: {{ t(`admin.blog.status.${item.statusFa}`) }}
              </Badge>
              <Badge :variant="statusBadgeVariant(item.statusEn)" data-slot="status-en">
                {{ t("admin.blog.articles.localePrefix.en") }}: {{ t(`admin.blog.status.${item.statusEn}`) }}
              </Badge>
            </template>
            <template #actions>
              <AdminBlogArticleRowActions
                :article="item"
                :title="displayTitle(item).text"
                @edit="navigateTo(editPath(item))"
                @delete="askDelete(item)"
              />
            </template>
          </AdminRowCard>
        </template>
        <template #empty>
          <DataTableEmpty
            :title="t('admin.blog.articles.noResults.title')"
            :description="t('admin.blog.articles.noResults.description')"
          >
            <Button type="button" variant="outline" @click="router.replace({ query: {} })">
              {{ t("admin.blog.articles.clearFilters") }}
            </Button>
          </DataTableEmpty>
        </template>
      </AdminCardList>
    </div>

    <AlertDialog v-model:open="deleteOpen">
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{{ t("admin.blog.articles.deleteDialog.title") }}</AlertDialogTitle>
          <AlertDialogDescription class="grid gap-2">
            <span>
              {{
                t(`admin.blog.articles.deleteDialog.${deleteWarningKey}`, {
                  title: deleting ? displayTitle(deleting).text : "",
                })
              }}
            </span>
            <span>{{ t("admin.blog.articles.deleteDialog.consequence") }}</span>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{{ t("admin.blog.articles.deleteDialog.cancel") }}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" @click="confirmDelete">
            {{ t("admin.blog.articles.deleteDialog.confirm") }}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>
