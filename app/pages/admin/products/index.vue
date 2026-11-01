<script setup lang="ts">
import { IconPhoto, IconPlus } from "@tabler/icons-vue";
import { useDebounceFn } from "@vueuse/core";
import { h, resolveComponent } from "vue";
import { toast } from "vue-sonner";
import type { ColumnDef } from "@tanstack/vue-table";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable, DataTableEmpty, type DataTableFeatures } from "@/components/ui/data-table";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { ADMIN_NAV_ICONS } from "~/components/admin/admin-nav-icons";
import AdminSearchInput from "~/components/admin/AdminSearchInput.vue";
import AdminAnalyticsStrip from "~/components/admin/AdminAnalyticsStrip.vue";
import AdminEmptyState from "~/components/admin/AdminEmptyState.vue";
import AdminSetupChecklist from "~/components/admin/AdminSetupChecklist.vue";
import ProductBrandFilter from "~/components/admin/ProductBrandFilter.vue";
import ProductRowActions from "~/components/admin/ProductRowActions.vue";
import { useProductStateMutations } from "~/composables/admin/useAdminProduct";
import { useAdminProductsList } from "~/composables/admin/useAdminProducts";
import { ADMIN_PAGE_SIZE } from "~~/shared/schemas/admin-list";
import type { AdminProductRow } from "~~/shared/schemas/admin-products";
import { PERFUME_AVAILABILITIES, PERFUME_GENDERS, PERFUME_STATUSES, PERFUME_TEMPERATURES } from "~~/shared/constants/database-enums";
import { parseApiError } from "~~/shared/utils/api-error-client";
import { formatDate } from "~~/shared/utils/format-date";
import { localizedPath } from "~~/shared/utils/locale-path";
import { buildProductListUrlQuery, parseProductListUrl, type ProductListState } from "~~/shared/utils/product-list-url";

// The admin Products list (admin-products spec): server-driven table with search and filters in the
// URL, Previous/Next pages, and the empty state when there are no perfumes at all.
definePageMeta({ permission: "view-products" });

const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();
const { session } = useAuthSession();
useHead({ title: () => t("admin.nav.items.products") });

const digitLocale = computed(() => (locale.value === "en" ? "en" : "fa"));
const localePath = (path: string) => localizedPath(path, digitLocale.value);
const permissions = computed(() => (session.value?.loggedIn ? (session.value.user?.permissions ?? []) : []));
const canCreate = computed(() => permissions.value.includes("create-products"));
const canImport = computed(() => permissions.value.includes("import-catalog"));
const canEdit = computed(() => permissions.value.includes("edit-products"));
const canArchive = computed(() => permissions.value.includes("archive-products"));
const showActions = computed(() => canEdit.value || canArchive.value);

// The URL is the single source of the list state.
const state = computed(() => parseProductListUrl(route.query));
const hasFilters = computed(() => Boolean(state.value.q || state.value.status || state.value.availability || state.value.brand || state.value.gender || state.value.temperature));
const setState = (next: Partial<ProductListState>) => router.replace({ query: buildProductListUrlQuery({ ...state.value, page: 1, ...next }) });

const searchText = ref(state.value.q ?? "");
watch(() => state.value.q, (value) => (searchText.value = value ?? ""));
const applySearch = useDebounceFn((value: string) => setState({ q: value.trim() || undefined }), 300);
watch(searchText, (value) => {
  if (value.trim() !== (state.value.q ?? "")) applySearch(value);
});

const list = useAdminProductsList(state);
const total = computed(() => list.data.value?.total ?? 0);
const isEmpty = computed(() => Boolean(list.data.value) && total.value === 0 && !hasFilters.value);
// A page past the end moves to the last page (the server answers 200 with no rows).
watch(
  () => list.data.value,
  (data) => {
    if (data && data.items.length === 0 && data.total > 0 && state.value.page > 1) setState({ page: Math.ceil(data.total / ADMIN_PAGE_SIZE) });
  },
);

const ALL = "all";
const filterSelects = [
  { key: "status", values: PERFUME_STATUSES, ns: "status" },
  { key: "availability", values: PERFUME_AVAILABILITIES, ns: "availability" },
  { key: "gender", values: PERFUME_GENDERS, ns: "gender" },
  { key: "temperature", values: PERFUME_TEMPERATURES, ns: "temperature" },
] as const;

// Archive asks first; Restore acts at once (the perfume comes back as a draft). Both send the row's version.
const { transition } = useProductStateMutations();
const archiving = ref<AdminProductRow | null>(null);
const archiveOpen = ref(false);
const askArchive = (product: AdminProductRow) => {
  archiving.value = product;
  archiveOpen.value = true;
};
async function changeState(product: AdminProductRow, action: "archive" | "restore") {
  try {
    await transition.mutateAsync({ id: product.id, action, expectedUpdatedAt: product.updatedAt });
    toast.success(t(action === "archive" ? "admin.products.toast.archived" : "admin.products.toast.restored"));
  } catch (error) {
    const parsed = parseApiError(error);
    if (parsed.code === "stale_version") {
      toast.error(t("admin.products.toast.stale"));
      list.refetch();
    } else if (parsed.code === "invalid_transition") {
      toast.error(t("admin.products.toast.invalidTransition"));
      list.refetch();
    } else if (parsed.status !== 401 && parsed.status !== 403) toast.error(t("admin.products.toast.stateFailed"));
  }
}
// `archiving` outlives the dialog's closing: the confirm button closes the dialog before its click handler runs.
async function confirmArchive() {
  const product = archiving.value;
  if (!product) return;
  try {
    await changeState(product, "archive");
  } finally {
    archiving.value = null;
  }
}

const NuxtLink = resolveComponent("NuxtLink");
const displayName = (product: AdminProductRow) => {
  const preferred = locale.value === "en" ? product.name.en : product.name.fa;
  if (preferred) return { text: preferred, note: "" };
  const other = locale.value === "en" ? product.name.fa : product.name.en;
  if (other) return { text: other, note: locale.value === "en" ? t("admin.products.name.noEn") : t("admin.products.name.noFa") };
  return { text: t("admin.products.name.untitled"), note: "" };
};
const editPath = (product: AdminProductRow) => localePath(`/admin/products/${product.id}`);
const statusVariant = { draft: "secondary", published: "default", archived: "outline" } as const;

const columns = computed<ColumnDef<DataTableFeatures, AdminProductRow>[]>(() => [
  {
    id: "image",
    header: t("admin.products.columns.image"),
    cell: ({ row }) => {
      const image = row.original.primaryImage;
      return image
        ? h("img", { src: image.url, alt: (locale.value === "en" ? image.altEn : image.altFa) ?? "", class: "bg-muted size-10 rounded-md object-cover", loading: "lazy" })
        : h("div", { class: "bg-muted text-muted-foreground flex size-10 items-center justify-center rounded-md", role: "img", "aria-label": t("admin.products.noImage") }, [h(IconPhoto, { class: "size-4", "aria-hidden": "true" })]);
    },
  },
  {
    id: "name",
    header: t("admin.products.columns.name"),
    cell: ({ row }) => {
      const { text, note } = displayName(row.original);
      const label = canEdit.value ? h(NuxtLink, { to: editPath(row.original), class: "font-medium hover:underline" }, () => text) : h("span", { class: "font-medium" }, text);
      return h("div", { class: "grid" }, [label, note ? h("span", { class: "text-muted-foreground text-xs" }, note) : null]);
    },
  },
  {
    id: "brand",
    header: t("admin.products.columns.brand"),
    cell: ({ row }) => {
      const brand = row.original.brand;
      return brand ? (locale.value === "fa" && brand.nameFa ? brand.nameFa : brand.nameEn) : "—";
    },
  },
  {
    id: "status",
    header: t("admin.products.columns.status"),
    cell: ({ row }) => h(Badge, { variant: statusVariant[row.original.status] }, () => t(`admin.products.status.${row.original.status}`)),
  },
  {
    id: "availability",
    header: t("admin.products.columns.availability"),
    cell: ({ row }) =>
      row.original.availability === "unavailable"
        ? h(Badge, { variant: "destructive" }, () => t("admin.products.availability.unavailable"))
        : h("span", { class: "text-muted-foreground text-sm" }, t("admin.products.availability.available")),
  },
  { id: "gender", header: t("admin.products.columns.gender"), cell: ({ row }) => (row.original.gender ? t(`admin.products.gender.${row.original.gender}`) : "—") },
  { id: "updated", header: t("admin.products.columns.updated"), cell: ({ row }) => formatDate(row.original.updatedAt, digitLocale.value) },
  ...(showActions.value
    ? [
        {
          id: "actions",
          header: t("admin.products.columns.actions"),
          cell: ({ row }: { row: { original: AdminProductRow } }) =>
            h(ProductRowActions, {
              name: displayName(row.original).text,
              status: row.original.status,
              canEdit: canEdit.value,
              canArchive: canArchive.value,
              onEdit: () => navigateTo(editPath(row.original)),
              onArchive: () => askArchive(row.original),
              onRestore: () => changeState(row.original, "restore"),
            }),
        } as ColumnDef<DataTableFeatures, AdminProductRow>,
      ]
    : []),
]);
</script>

<template>
  <div class="flex flex-col gap-4">
    <AdminPageHeader :title="t('admin.nav.items.products')" :icon="ADMIN_NAV_ICONS.products">
      <template v-if="canCreate && !isEmpty" #actions>
        <Button as-child><NuxtLink :to="localePath('/admin/products/new')"><IconPlus aria-hidden="true" />{{ t("admin.products.newButton") }}</NuxtLink></Button>
      </template>
    </AdminPageHeader>
    <AdminAnalyticsStrip v-if="!isEmpty" strip-key="products" />
    <div v-if="!isEmpty" class="flex w-full flex-wrap items-center gap-2" role="search">
      <AdminSearchInput v-model="searchText" class="max-w-xs min-w-48 flex-1" :aria-label="t('admin.products.searchLabel')" :placeholder="t('admin.products.searchPlaceholder')" />
      <Select v-for="filter in filterSelects" :key="filter.key" :model-value="state[filter.key] ?? ALL" @update:model-value="(value) => setState({ [filter.key]: value === ALL ? undefined : String(value) })">
        <SelectTrigger class="w-36" :aria-label="t(`admin.products.filters.${filter.key}`)"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem :value="ALL">{{ t("admin.products.filters.all") }}: {{ t(`admin.products.filters.${filter.key}`) }}</SelectItem>
          <SelectItem v-for="value in filter.values" :key="value" :value="value">{{ t(`admin.products.${filter.ns}.${value}`) }}</SelectItem>
        </SelectContent>
      </Select>
      <ProductBrandFilter :model-value="state.brand" @update:model-value="(value) => setState({ brand: value })" />
      <Button v-if="hasFilters" type="button" variant="ghost" @click="router.replace({ query: {} })">{{ t("admin.products.clearFilters") }}</Button>
    </div>

    <div v-if="list.isError.value && !list.data.value" role="alert" class="flex flex-col items-start gap-3 rounded-lg border p-4">
      <p class="text-sm font-medium">{{ t("admin.products.loadError") }}</p>
      <Button type="button" variant="outline" size="sm" @click="list.refetch()">{{ t("admin.shell.retry") }}</Button>
    </div>
    <div v-else-if="list.isPending.value" class="grid gap-2" data-slot="list-loading" aria-busy="true">
      <Skeleton v-for="n in 5" :key="n" class="h-14 w-full" />
    </div>
    <AdminEmptyState v-else-if="isEmpty" :icon="ADMIN_NAV_ICONS.products" :title="t('admin.products.empty.title')" :description="t('admin.products.empty.description')">
      <AdminSetupChecklist record="products" />
      <template v-if="canCreate || canImport" #actions>
        <div class="flex flex-col items-center gap-3">
          <Button v-if="canCreate" as-child><NuxtLink :to="localePath('/admin/products/new')"><IconPlus aria-hidden="true" />{{ t("admin.products.newButton") }}</NuxtLink></Button>
          <!-- Not a setup-checklist item: the checklist stays the prerequisites of creating one perfume by hand. -->
          <NuxtLink v-if="canImport" :to="localePath('/admin/import')" class="text-muted-foreground text-sm underline-offset-4 hover:underline" data-testid="products-import-link">{{ t("admin.products.empty.import") }}</NuxtLink>
        </div>
      </template>
    </AdminEmptyState>
    <div v-else class="overflow-x-auto" :class="list.isPlaceholderData.value ? 'opacity-60' : undefined">
      <DataTable
        :columns="columns"
        :data="list.data.value?.items ?? []"
        :row-count="total"
        :page-size="ADMIN_PAGE_SIZE"
        :page="state.page"
        :row-class="(row) => (row.status === 'archived' ? 'opacity-60' : undefined)"
        @update:page="(next: number) => setState({ page: next })"
      >
        <template #empty>
          <DataTableEmpty :title="t('admin.products.noResults.title')" :description="t('admin.products.noResults.description')">
            <Button type="button" variant="outline" @click="router.replace({ query: {} })">{{ t("admin.products.clearFilters") }}</Button>
          </DataTableEmpty>
        </template>
      </DataTable>
    </div>

    <AlertDialog v-model:open="archiveOpen">
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{{ t("admin.products.archiveDialog.title") }}</AlertDialogTitle>
          <AlertDialogDescription>{{ t("admin.products.archiveDialog.description", { name: archiving ? displayName(archiving).text : "" }) }}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{{ t("admin.products.archiveDialog.cancel") }}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" @click="confirmArchive">{{ t("admin.products.archiveDialog.confirm") }}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>
