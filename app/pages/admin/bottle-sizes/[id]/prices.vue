<script setup lang="ts">
import { IconArrowLeft } from "@tabler/icons-vue";
import { h, reactive } from "vue";
import { onBeforeRouteLeave, onBeforeRouteUpdate } from "vue-router";
import { toast } from "vue-sonner";
import type { ColumnDef } from "@tanstack/vue-table";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable, type DataTableFeatures } from "@/components/ui/data-table";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ADMIN_NAV_ICONS } from "~/components/admin/admin-nav-icons";
import AdminForbiddenAlert from "~/components/admin/AdminForbiddenAlert.vue";
import { useAdminBottleSizePrices, useBottleSizeMutations, useSaveBottleSizePrices } from "~/composables/admin/useAdminBottleSizes";
import { cleanPriceInput } from "~/utils/product-form";
import { BOTTLE_SIZE_PRICE_SCOPES, type AdminBottleSizePriceRow, type BottleSizePriceScope } from "~~/shared/schemas/admin-bottle-sizes";
import { ADMIN_PAGE_SIZE } from "~~/shared/schemas/admin-list";
import { parseApiError, parseFieldErrors } from "~~/shared/utils/api-error-client";
import { localizedPath } from "~~/shared/utils/locale-path";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";

// The price panel of a disabled bottle size (admin-bottle-sizes spec): the perfumes that lack its
// price, with one Toman field each, saved a page at a time; then Enable. `scope` and `page` live in
// the URL. Unsaved entries are guarded on every way out of the page.
definePageMeta({ permission: "manage-bottle-sizes" });

const { t, locale } = useI18n();
const route = useRoute();
const router = useRouter();
const { session } = useAuthSession();

const digitLocale = computed(() => (locale.value === "en" ? "en" : "fa"));
const digits = (value: number) => toLocaleDigits(String(value), digitLocale.value);
const localePath = (path: string) => localizedPath(path, digitLocale.value);
const permissions = computed(() => (session.value?.loggedIn ? (session.value.user?.permissions ?? []) : []));
const canPrice = computed(() => permissions.value.includes("manage-product-prices"));
const canEditProducts = computed(() => permissions.value.includes("edit-products"));
const listPath = computed(() => localePath("/admin/bottle-sizes"));

const sizeId = computed(() => String(route.params.id));
const scope = computed<BottleSizePriceScope>(() => (BOTTLE_SIZE_PRICE_SCOPES as readonly string[]).includes(String(route.query.scope)) ? (route.query.scope as BottleSizePriceScope) : "missing");
const page = computed(() => {
  const value = Number(route.query.page);
  return Number.isInteger(value) && value >= 1 ? value : 1;
});
const setQuery = (next: { scope?: BottleSizePriceScope; page?: number }) => {
  const nextScope = next.scope ?? scope.value;
  const nextPage = next.page ?? page.value;
  const query: Record<string, string> = {};
  if (nextScope !== "missing") query.scope = nextScope;
  if (nextPage > 1) query.page = String(nextPage);
  return router.replace({ query });
};

const panel = useAdminBottleSizePrices(sizeId, computed(() => ({ scope: scope.value, page: page.value })), canPrice);
const data = computed(() => panel.data.value);
const total = computed(() => data.value?.total ?? 0);
const sizeLabel = computed(() => (data.value ? t("admin.bottleSizes.sizeLabel", { ml: digits(data.value.size.sizeMl) }) : ""));
useHead({ title: () => (sizeLabel.value ? t("admin.bottleSizes.panel.title", { size: sizeLabel.value }) : t("admin.nav.items.bottleSizes")) });
const failure = computed(() => (panel.isError.value ? parseApiError(panel.error.value) : null));
const enabledNotice = computed(() => failure.value?.status === 409);
const missingNotice = computed(() => failure.value?.status === 404);
// A page past the end moves to the last page (the server answers 200 with no rows).
watch(
  () => data.value,
  (next) => {
    if (next && next.items.length === 0 && next.total > 0 && page.value > 1) setQuery({ page: Math.ceil(next.total / ADMIN_PAGE_SIZE) });
  },
);

// ---- entries ----
const edits = reactive<Record<string, string>>({});
const rowErrors = reactive<Record<string, string>>({});
const drop = (record: Record<string, string>, key: string) => Reflect.deleteProperty(record, key);
const clearErrors = () => Object.keys(rowErrors).forEach((key) => drop(rowErrors, key));
const clearEntries = () => {
  Object.keys(edits).forEach((key) => drop(edits, key));
  clearErrors();
};
const storedPrice = (perfumeId: string) => data.value?.items.find((item) => item.perfumeId === perfumeId)?.priceToman ?? null;
// Blank cells are left unchanged; an entry equal to the stored price is not a change.
const entered = computed(() => Object.entries(edits).filter(([, value]) => value.trim() !== ""));
const changes = computed(() => entered.value.filter(([perfumeId, value]) => String(storedPrice(perfumeId) ?? "") !== value.trim()));
const dirty = computed(() => changes.value.length > 0);
const isPrice = (value: string) => /^[0-9]+$/.test(value) && Number(value) > 0;

// ---- leave guard: every way out of the page (page, scope, another route, closing the tab) ----
const discardOpen = ref(false);
let settleDiscard: ((leave: boolean) => void) | null = null;
const confirmDiscard = () =>
  new Promise<boolean>((resolve) => {
    settleDiscard = resolve;
    discardOpen.value = true;
  });
const answerDiscard = (leave: boolean) => {
  settleDiscard?.(leave);
  settleDiscard = null;
  discardOpen.value = false;
};
watch(discardOpen, (open) => {
  if (!open && settleDiscard) answerDiscard(false); // closed with Escape: stay
});
const guard = async () => {
  if (!dirty.value) return true;
  const leave = await confirmDiscard();
  if (leave) clearEntries();
  return leave;
};
onBeforeRouteUpdate(guard);
onBeforeRouteLeave(guard);
const warnOnUnload = (event: BeforeUnloadEvent) => {
  if (dirty.value) event.preventDefault();
};
onMounted(() => window.addEventListener("beforeunload", warnOnUnload));
onBeforeUnmount(() => window.removeEventListener("beforeunload", warnOnUnload));

// ---- save ----
const save = useSaveBottleSizePrices(sizeId);
const rowMessage = (code: string) => (code === "not_found" ? t("admin.bottleSizes.panel.errors.notFound") : t("admin.bottleSizes.panel.errors.invalid"));
async function submit() {
  clearErrors();
  const invalid = changes.value.filter(([, value]) => !isPrice(value.trim()));
  if (invalid.length > 0) {
    for (const [perfumeId] of invalid) rowErrors[perfumeId] = rowMessage("invalid");
    return;
  }
  const prices = Object.fromEntries(changes.value.map(([perfumeId, value]) => [perfumeId, Number(value.trim())]));
  try {
    const result = await save.mutateAsync(prices);
    toast.success(t("admin.bottleSizes.panel.toast.saved", { count: digits(result.updated) }, result.updated));
    clearEntries();
  } catch (error) {
    const parsed = parseApiError(error);
    const fieldErrors = parseFieldErrors(error);
    const keyed = Object.entries(fieldErrors).flatMap(([key, codes]) => (key.startsWith("prices.") ? [[key.slice("prices.".length), codes[0] ?? "invalid"] as const] : []));
    if (keyed.length > 0) for (const [perfumeId, code] of keyed) rowErrors[perfumeId] = rowMessage(code);
    else if (parsed.code === "invalid_transition") toast.error(t("admin.bottleSizes.panel.toast.changed"));
    else if (parsed.status !== 401 && parsed.status !== 403) toast.error(t("admin.bottleSizes.panel.toast.saveFailed"));
  }
}

// ---- enable ----
const { enable } = useBottleSizeMutations();
const blocking = computed(() => (data.value ? data.value.coverage.publishedTotal - data.value.coverage.publishedPriced : 0));
const enableBlocked = computed(() => blocking.value > 0 || dirty.value);
const enableReason = computed(() =>
  dirty.value ? t("admin.bottleSizes.panel.enableUnsaved") : t("admin.bottleSizes.actions.enableBlocked", { count: digits(blocking.value) }, blocking.value),
);
async function enableSize() {
  if (!data.value || enableBlocked.value) return;
  const label = sizeLabel.value;
  try {
    await enable.mutateAsync(sizeId.value);
    toast.success(t("admin.bottleSizes.toast.enabled", { size: label }));
    await router.push(listPath.value);
  } catch (error) {
    const parsed = parseApiError(error);
    if (parsed.code === "prices_incomplete") toast.error(t("admin.bottleSizes.panel.toast.stillBlocked"));
    else if (parsed.code === "invalid_transition") toast.error(t("admin.bottleSizes.toast.changed"));
    else if (parsed.status !== 401 && parsed.status !== 403) toast.error(t("admin.bottleSizes.toast.enableFailed"));
    panel.refetch();
  }
}

// ---- table ----
const NuxtLink = resolveComponent("NuxtLink");
const displayName = (row: AdminBottleSizePriceRow) => {
  const preferred = locale.value === "en" ? row.name.en : row.name.fa;
  if (preferred) return { text: preferred, note: "" };
  const other = locale.value === "en" ? row.name.fa : row.name.en;
  if (other) return { text: other, note: locale.value === "en" ? t("admin.products.name.noEn") : t("admin.products.name.noFa") };
  return { text: t("admin.products.name.untitled"), note: "" };
};
const statusVariant = { draft: "secondary", published: "default", archived: "outline" } as const;
// The price cell reads the entries itself, so typing re-renders the cell and not the table.
const PriceCell = defineComponent({
  props: { perfumeId: { type: String, required: true }, label: { type: String, required: true } },
  setup(props) {
    return () =>
      h("div", { class: "grid gap-1" }, [
        h(InputGroup, { class: "max-w-56" }, () => [
          h(InputGroupInput, {
            id: `price-${props.perfumeId}`,
            "aria-label": props.label,
            "aria-invalid": rowErrors[props.perfumeId] ? "true" : undefined,
            "aria-describedby": rowErrors[props.perfumeId] ? `price-${props.perfumeId}-error` : undefined,
            modelValue: edits[props.perfumeId] ?? "",
            dir: "ltr",
            inputmode: "numeric",
            autocomplete: "off",
            placeholder: "0",
            "onUpdate:modelValue": (value: string | number) => {
              edits[props.perfumeId] = cleanPriceInput(String(value));
              drop(rowErrors, props.perfumeId);
            },
          }),
          h(InputGroupAddon, { align: "inline-end" }, () => t("admin.bottleSizes.panel.toman")),
        ]),
        rowErrors[props.perfumeId] ? h("p", { id: `price-${props.perfumeId}-error`, class: "text-destructive text-sm", role: "alert" }, rowErrors[props.perfumeId]) : null,
      ]);
  },
});
const columns = computed<ColumnDef<DataTableFeatures, AdminBottleSizePriceRow>[]>(() => [
  {
    id: "name",
    header: t("admin.bottleSizes.panel.columns.perfume"),
    cell: ({ row }) => {
      const { text, note } = displayName(row.original);
      const label = canEditProducts.value ? h(NuxtLink, { to: localePath(`/admin/products/${row.original.perfumeId}`), class: "font-medium hover:underline" }, () => text) : h("span", { class: "font-medium" }, text);
      return h("div", { class: "grid" }, [label, note ? h("span", { class: "text-muted-foreground text-xs" }, note) : null]);
    },
  },
  { id: "status", header: t("admin.bottleSizes.panel.columns.status"), cell: ({ row }) => h(Badge, { variant: statusVariant[row.original.status] }, () => t(`admin.products.status.${row.original.status}`)) },
  {
    id: "availability",
    header: t("admin.bottleSizes.panel.columns.availability"),
    cell: ({ row }) => (row.original.availability === "unavailable" ? h(Badge, { variant: "destructive" }, () => t("admin.products.availability.unavailable")) : "—"),
  },
  {
    id: "price",
    header: t("admin.bottleSizes.panel.columns.price"),
    cell: ({ row }) => h(PriceCell, { perfumeId: row.original.perfumeId, label: t("admin.bottleSizes.panel.priceLabel", { name: displayName(row.original).text, size: sizeLabel.value }) }),
  },
]);
</script>

<template>
  <div class="flex flex-col gap-4">
    <AdminForbiddenAlert v-if="!canPrice" />
    <template v-else>
      <AdminPageHeader :title="data ? t('admin.bottleSizes.panel.title', { size: sizeLabel }) : t('admin.nav.items.bottleSizes')" :icon="ADMIN_NAV_ICONS['bottle-sizes']">
        <template #actions>
          <Button as-child variant="outline"><NuxtLink :to="listPath"><IconArrowLeft class="rtl:rotate-180" aria-hidden="true" />{{ t("admin.bottleSizes.panel.back") }}</NuxtLink></Button>
          <Tooltip v-if="data && enableBlocked">
            <TooltipTrigger as-child>
              <span class="inline-block" data-slot="enable-blocked">
                <Button type="button" disabled :aria-description="enableReason">{{ t("admin.bottleSizes.panel.enable") }}</Button>
              </span>
            </TooltipTrigger>
            <TooltipContent>{{ enableReason }}</TooltipContent>
          </Tooltip>
          <Button v-else-if="data" type="button" :disabled="enable.isPending.value" @click="enableSize">{{ t("admin.bottleSizes.panel.enable") }}</Button>
        </template>
      </AdminPageHeader>

      <div v-if="enabledNotice" role="status" class="flex flex-col items-start gap-3 rounded-lg border p-4" data-slot="size-enabled-notice">
        <p class="text-sm font-medium">{{ t("admin.bottleSizes.panel.enabledNotice") }}</p>
        <Button as-child variant="outline" size="sm"><NuxtLink :to="listPath">{{ t("admin.bottleSizes.panel.back") }}</NuxtLink></Button>
      </div>
      <div v-else-if="missingNotice" role="status" class="flex flex-col items-start gap-3 rounded-lg border p-4" data-slot="size-missing-notice">
        <p class="text-sm font-medium">{{ t("admin.bottleSizes.panel.missingNotice") }}</p>
        <Button as-child variant="outline" size="sm"><NuxtLink :to="listPath">{{ t("admin.bottleSizes.panel.back") }}</NuxtLink></Button>
      </div>
      <div v-else-if="panel.isError.value && !data" role="alert" class="flex flex-col items-start gap-3 rounded-lg border p-4">
        <p class="text-sm font-medium">{{ t("admin.bottleSizes.panel.loadError") }}</p>
        <Button type="button" variant="outline" size="sm" @click="panel.refetch()">{{ t("admin.shell.retry") }}</Button>
      </div>
      <div v-else-if="panel.isPending.value" class="grid gap-2" data-slot="price-panel-loading" aria-busy="true">
        <Skeleton v-for="n in 5" :key="n" class="h-12 w-full" />
      </div>
      <template v-else-if="data">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="grid gap-0.5" data-slot="price-coverage">
            <p class="font-medium">
              {{ data.coverage.publishedTotal === 0 ? t("admin.bottleSizes.coverage.noPublished") : t("admin.bottleSizes.coverage.disabled", { priced: digits(data.coverage.publishedPriced), total: digits(data.coverage.publishedTotal) }) }}
            </p>
            <p v-if="data.coverage.draftMissing + data.coverage.archivedMissing > 0" class="text-muted-foreground text-sm">
              {{ t("admin.bottleSizes.panel.otherMissing", { count: digits(data.coverage.draftMissing + data.coverage.archivedMissing) }, data.coverage.draftMissing + data.coverage.archivedMissing) }}
            </p>
          </div>
          <div class="flex items-center gap-2" role="group" :aria-label="t('admin.bottleSizes.panel.scope.label')">
            <Button v-for="option in BOTTLE_SIZE_PRICE_SCOPES" :key="option" type="button" size="sm" :variant="scope === option ? 'secondary' : 'outline'" :aria-pressed="scope === option" @click="setQuery({ scope: option, page: 1 })">
              {{ t(`admin.bottleSizes.panel.scope.${option}`) }}
            </Button>
          </div>
        </div>

        <div v-if="total === 0" class="flex flex-col items-start gap-3 rounded-lg border border-dashed p-6" data-slot="price-panel-empty">
          <p class="text-sm font-medium">{{ scope === "missing" ? (data.coverage.publishedTotal + data.coverage.draftMissing + data.coverage.archivedMissing === 0 && data.coverage.publishedPriced === 0 ? t("admin.bottleSizes.panel.noPerfumes", { size: sizeLabel }) : t("admin.bottleSizes.panel.allPriced", { size: sizeLabel })) : t("admin.bottleSizes.panel.noPerfumes", { size: sizeLabel }) }}</p>
        </div>
        <div v-else class="grid grid-cols-[minmax(0,1fr)] gap-3" :class="panel.isPlaceholderData.value ? 'opacity-60' : undefined">
          <DataTable :columns="columns" :data="data.items" :row-count="total" :page-size="ADMIN_PAGE_SIZE" :page="page" @update:page="(next: number) => setQuery({ page: next })" />
          <div class="flex flex-wrap items-center justify-between gap-3">
            <p class="text-muted-foreground text-sm" role="status">{{ dirty ? t("admin.bottleSizes.panel.unsaved", { count: digits(changes.length) }, changes.length) : t("admin.bottleSizes.panel.hint") }}</p>
            <Button type="button" :disabled="!dirty || save.isPending.value" @click="submit">{{ t("admin.bottleSizes.panel.save") }}</Button>
          </div>
        </div>
      </template>
    </template>

    <AlertDialog v-model:open="discardOpen">
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{{ t("admin.bottleSizes.panel.discard.title") }}</AlertDialogTitle>
          <AlertDialogDescription>{{ t("admin.bottleSizes.panel.discard.description") }}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel @click="answerDiscard(false)">{{ t("admin.bottleSizes.panel.discard.stay") }}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" @click="answerDiscard(true)">{{ t("admin.bottleSizes.panel.discard.leave") }}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>
