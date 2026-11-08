<script setup lang="ts">
import { IconPlus } from "@tabler/icons-vue";
import { useDebounceFn } from "@vueuse/core";
import { h } from "vue";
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
import { Button } from "@/components/ui/button";
import {
  DataTable,
  DataTableEmpty,
  type DataTableFeatures,
} from "@/components/ui/data-table";
import { Skeleton } from "@/components/ui/skeleton";
import { ADMIN_NAV_ICONS } from "~/components/admin/admin-nav-icons";
import AdminSearchInput from "~/components/admin/AdminSearchInput.vue";
import AdminEmptyState from "~/components/admin/AdminEmptyState.vue";
import AdminCardList from "~/components/admin/AdminCardList.vue";
import AdminStatCard from "~/components/admin/AdminStatCard.vue";
import AdminViewSwitch from "~/components/admin/AdminViewSwitch.vue";
import type { AdminListView } from "~/components/admin/admin-list-view";
import TaxonomyFormDialog from "~/components/admin/TaxonomyFormDialog.vue";
import TaxonomyRowActions from "~/components/admin/TaxonomyRowActions.vue";
import {
  useAdminTaxonomyList,
  useTaxonomyMutations,
} from "~/composables/admin/useAdminTaxonomy";
import { ADMIN_PAGE_SIZE } from "~~/shared/schemas/admin-list";
import type {
  AdminTaxonomyRow,
  TaxonomyKind,
} from "~~/shared/schemas/admin-taxonomy";
import { parseApiError } from "~~/shared/utils/api-error-client";
import { formatDate } from "~~/shared/utils/format-date";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { TAXONOMY_UI } from "~~/shared/utils/taxonomy-kinds";

// The admin list page shared by scent notes and occasions (admin-taxonomy spec): server-driven
// table, search and page in the URL, one create/edit dialog, delete only while unreferenced.
const props = defineProps<{ kind: TaxonomyKind }>();
const ui = TAXONOMY_UI[props.kind];
const ns = ui.namespace;

const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();
useHead({
  title: () =>
    t(
      `admin.nav.items.${ui.navKey.replace(/-(\w)/g, (_, c: string) => c.toUpperCase())}`,
    ),
});
const title = computed(() =>
  t(
    `admin.nav.items.${ui.navKey.replace(/-(\w)/g, (_, c: string) => c.toUpperCase())}`,
  ),
);

const digitLocale = computed(() => (locale.value === "en" ? "en" : "fa"));
// The URL is the single source of the list state: `q` and `page`.
const q = computed(() =>
  typeof route.query.q === "string" ? route.query.q.trim() : "",
);
const page = computed(() => {
  const value = Number(route.query.page);
  return Number.isInteger(value) && value >= 1 ? value : 1;
});
const setQuery = (next: { q?: string; page?: number }) => {
  const query: Record<string, string> = {};
  const nextQ = next.q ?? q.value;
  const nextPage = next.page ?? page.value;
  if (nextQ) query.q = nextQ;
  if (nextPage > 1) query.page = String(nextPage);
  return router.replace({ query });
};

const searchText = ref(q.value);
watch(q, (value) => (searchText.value = value));
const applySearch = useDebounceFn(
  (value: string) => setQuery({ q: value.trim(), page: 1 }),
  300,
);
watch(searchText, (value) => {
  if (value.trim() !== q.value) applySearch(value);
});

const list = useAdminTaxonomyList(
  props.kind,
  computed(() => ({ page: page.value, q: q.value })),
);
const total = computed(() => list.data.value?.total ?? 0);
// No records at all (not merely no search match): the page shows one empty-state Card instead of the table.
const isEmpty = computed(
  () => Boolean(list.data.value) && total.value === 0 && !q.value,
);
// A page past the end moves to the last page (the server answers 200 with no rows).
watch(
  () => list.data.value,
  (data) => {
    if (data && data.items.length === 0 && data.total > 0 && page.value > 1)
      setQuery({ page: Math.ceil(data.total / ADMIN_PAGE_SIZE) });
  },
);

// Record types that carry an image (scent notes) get a thumbnail column first.
const imageColumn = computed<ColumnDef<DataTableFeatures, AdminTaxonomyRow>[]>(
  () =>
    ui.imagePurpose
      ? [
          {
            id: "image",
            header: t(`${ns}.columns.image`),
            cell: ({ row }) =>
              row.original.image
                ? h("img", {
                    src: row.original.image.url,
                    alt:
                      locale.value === "en"
                        ? row.original.image.altEn
                        : row.original.image.altFa,
                    class: "bg-muted size-10 rounded-md object-cover",
                    loading: "lazy",
                  })
                : h("div", {
                    class: "bg-muted size-10 rounded-md",
                    "aria-hidden": "true",
                  }),
          },
        ]
      : [],
);
const columns = computed<ColumnDef<DataTableFeatures, AdminTaxonomyRow>[]>(
  () => [
    ...imageColumn.value,
    {
      id: "name",
      header: t(`${ns}.columns.name`),
      cell: ({ row }) =>
        h("div", { class: "grid" }, [
          h("span", { class: "font-medium" }, row.original.nameEn),
          h(
            "span",
            { class: "text-muted-foreground text-xs" },
            row.original.nameFa,
          ),
        ]),
    },
    {
      id: "perfumes",
      header: t(`${ns}.columns.perfumes`),
      cell: ({ row }) =>
        toLocaleDigits(String(row.original.perfumeCount), digitLocale.value),
    },
    {
      id: "updated",
      header: t(`${ns}.columns.updated`),
      cell: ({ row }) => formatDate(row.original.updatedAt, digitLocale.value),
    },
    {
      id: "actions",
      header: t(`${ns}.columns.actions`),
      cell: ({ row }) =>
        h(TaxonomyRowActions, {
          kind: props.kind,
          record: row.original,
          onEdit: () => openForm(row.original),
          onDelete: () => askDelete(row.original),
        }),
    },
  ],
);

// The card view (admin-shell spec "Table and card views"): one stat card per record, its name in the
// admin's language first, the perfume count as the headline. Not saved; tables first.
const view = ref<AdminListView>("table");
const nameOf = (record: AdminTaxonomyRow) => (locale.value === "en" ? record.nameEn : record.nameFa);
const otherNameOf = (record: AdminTaxonomyRow) => (locale.value === "en" ? record.nameFa : record.nameEn);

// Create / edit dialog and delete confirmation.
const formOpen = ref(false);
const editing = ref<AdminTaxonomyRow | null>(null);
const openForm = (record: AdminTaxonomyRow | null) => {
  editing.value = record;
  formOpen.value = true;
};
// `deleting` outlives the dialog's closing: the confirm button closes the dialog before its click handler runs.
const deleting = ref<AdminTaxonomyRow | null>(null);
const deleteOpen = ref(false);
const askDelete = (record: AdminTaxonomyRow) => {
  deleting.value = record;
  deleteOpen.value = true;
};
const { remove } = useTaxonomyMutations(props.kind);
async function confirmDelete() {
  const record = deleting.value;
  if (!record) return;
  try {
    await remove.mutateAsync(record.id);
    toast.success(t(`${ns}.toast.deleted`));
  } catch (error) {
    const parsed = parseApiError(error);
    if (parsed.code === "in_use") toast.error(t(`${ns}.toast.inUse`));
    else if (parsed.status !== 401 && parsed.status !== 403)
      toast.error(t(`${ns}.toast.deleteFailed`));
  } finally {
    deleting.value = null;
  }
}
</script>

<template>
  <div class="flex flex-col gap-4">
    <AdminPageHeader :title="title" :icon="ADMIN_NAV_ICONS[ui.navKey]">
      <template v-if="!isEmpty" #actions>
        <Button type="button" @click="openForm(null)"
          ><IconPlus aria-hidden="true" />{{ t(`${ns}.newButton`) }}</Button
        >
      </template>
      <template v-if="!isEmpty" #toolbar>
        <AdminSearchInput
          v-model="searchText"
          class="max-w-sm"
          :aria-label="t(`${ns}.searchLabel`)"
          :placeholder="t(`${ns}.searchPlaceholder`)"
        />
        <AdminViewSwitch v-model="view" />
      </template>
    </AdminPageHeader>

    <div
      v-if="list.isError.value && !list.data.value"
      role="alert"
      class="flex flex-col items-start gap-3 rounded-lg border p-4"
    >
      <p class="text-sm font-medium">{{ t(`${ns}.loadError`) }}</p>
      <Button
        type="button"
        variant="outline"
        size="sm"
        @click="list.refetch()"
        >{{ t("admin.shell.retry") }}</Button
      >
    </div>
    <div
      v-else-if="list.isPending.value"
      class="grid gap-2"
      data-slot="list-loading"
      aria-busy="true"
    >
      <Skeleton v-for="n in 5" :key="n" class="h-12 w-full" />
    </div>
    <AdminEmptyState
      v-else-if="isEmpty"
      :icon="ADMIN_NAV_ICONS[ui.navKey]"
      :title="t(`${ns}.empty.title`)"
      :description="t(`${ns}.empty.description`)"
    >
      <template #actions>
        <Button type="button" @click="openForm(null)"
          ><IconPlus aria-hidden="true" />{{ t(`${ns}.newButton`) }}</Button
        >
      </template>
    </AdminEmptyState>
    <div
      v-else
      :class="list.isPlaceholderData.value ? 'opacity-60' : undefined"
    >
      <AdminCardList
        v-if="view === 'cards'"
        layout="stats"
        :label="title"
        :items="list.data.value?.items ?? []"
        :total="total"
        :page-size="ADMIN_PAGE_SIZE"
        :page="page"
        @update:page="(next: number) => setQuery({ page: next })"
      >
        <template #default="{ item }">
          <AdminStatCard
            :title="nameOf(item)"
            :subtitle="otherNameOf(item)"
            :metric="{ value: toLocaleDigits(String(item.perfumeCount), digitLocale), label: t(`${ns}.columns.perfumes`) }"
            :footer="`${t(`${ns}.columns.updated`)} · ${formatDate(item.updatedAt, digitLocale)}`"
          >
            <template v-if="ui.imagePurpose" #media>
              <NuxtImg
                v-if="item.image"
                :src="item.image.url"
                :alt="locale === 'en' ? item.image.altEn : item.image.altFa"
                :width="item.image.width"
                :height="item.image.height"
                loading="lazy"
                sizes="40px"
                class="bg-muted size-10 shrink-0 rounded-md object-contain"
              />
              <div v-else class="bg-muted size-10 shrink-0 rounded-md" aria-hidden="true" />
            </template>
            <template #actions>
              <TaxonomyRowActions :kind="kind" :record="item" @edit="openForm(item)" @delete="askDelete(item)" />
            </template>
          </AdminStatCard>
        </template>
        <template #empty>
          <DataTableEmpty :title="t(`${ns}.noResults.title`)" :description="t(`${ns}.noResults.description`)">
            <Button type="button" variant="outline" @click="setQuery({ q: '', page: 1 })">{{ t(`${ns}.clearSearch`) }}</Button>
          </DataTableEmpty>
        </template>
      </AdminCardList>
      <DataTable
        v-else
        :columns="columns"
        :data="list.data.value?.items ?? []"
        :row-count="total"
        :page-size="ADMIN_PAGE_SIZE"
        :page="page"
        @update:page="(next: number) => setQuery({ page: next })"
      >
        <template #empty>
          <DataTableEmpty
            :title="t(`${ns}.noResults.title`)"
            :description="t(`${ns}.noResults.description`)"
          >
            <Button
              type="button"
              variant="outline"
              @click="setQuery({ q: '', page: 1 })"
              >{{ t(`${ns}.clearSearch`) }}</Button
            >
          </DataTableEmpty>
        </template>
      </DataTable>
    </div>

    <TaxonomyFormDialog
      v-model:open="formOpen"
      :kind="kind"
      :record="editing"
    />

    <AlertDialog v-model:open="deleteOpen">
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {{ t(`${ns}.deleteDialog.title`) }}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {{
              t(`${ns}.deleteDialog.description`, {
                name: deleting?.nameEn ?? "",
              })
            }}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>
            {{ t(`${ns}.deleteDialog.cancel`) }}
          </AlertDialogCancel>
          <AlertDialogAction variant="destructive" @click="confirmDelete">
            {{ t(`${ns}.deleteDialog.confirm`) }}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>
