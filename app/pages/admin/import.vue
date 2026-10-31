<script setup lang="ts">
import { Button } from "@/components/ui/button";
import { ADMIN_NAV_ICONS } from "~/components/admin/admin-nav-icons";
import CatalogImportPreview from "~/components/admin/CatalogImportPreview.vue";
import CatalogImportUpload from "~/components/admin/CatalogImportUpload.vue";
import CatalogImportWaiting from "~/components/admin/CatalogImportWaiting.vue";
import { useCatalogImportPreview } from "~/composables/admin/useAdminCatalogImport";
import { selectCatalog, formatBytes, type CatalogSelection } from "~/utils/catalog-import-files";
import { CatalogImportRequestError } from "~/utils/catalog-import-upload";
import type { ImportPreview } from "~~/shared/schemas/admin-catalog-import";
import { precheckImport } from "~~/shared/utils/catalog-import/precheck";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";

// Import catalog (admin-catalog-import spec): choose files, upload with progress, check, preview. Cancel returns to
// the upload stage at any point before the commit, which arrives in a later slice. Nothing is saved by this page yet.
definePageMeta({ permission: "import-catalog" });

const { t, te, locale } = useI18n();
useHead({ title: () => t("admin.importCatalog.title") });
const digitLocale = computed(() => (locale.value === "en" ? "en" : "fa"));
const digits = (value: number | string) => toLocaleDigits(String(value), digitLocale.value);

type Stage = "select" | "uploading" | "checking" | "preview" | "error";
const stage = ref<Stage>("select");
const selection = ref<CatalogSelection>({ catalog: null, images: [], problem: null });
const problem = ref<string | null>(null);
const sent = ref(0);
const total = ref(0);
const preview = ref<ImportPreview | null>(null);
const errorText = ref("");
let controller: AbortController | null = null;

// The browser's own files by the path the JSON names, for the thumbnails.
const fileMap = computed(() => new Map(selection.value.images.map((image) => [image.path, image.file])));

const checkingText = computed(() => {
  const count = selection.value.images.length;
  return count ? `${t("admin.importCatalog.checking.text")} ${t("admin.importCatalog.checking.images", { count: digits(count) })}` : t("admin.importCatalog.checking.text");
});

const previewMutation = useCatalogImportPreview();

const capText = (cap: string, limit: number, actual: number) =>
  t("admin.importCatalog.upload.overCap", { what: t(`admin.importCatalog.upload.caps.${cap}`), limit: digits(limit), actual: digits(actual) });

async function onPick(files: File[]) {
  preview.value = null;
  const chosen = selectCatalog(files);
  selection.value = chosen;
  problem.value = chosen.problem ? t(`admin.importCatalog.upload.${chosen.problem}`) : null;
  if (!chosen.catalog) return;
  // The browser looks at counts and sizes first, so an over-cap file is named before anything is uploaded.
  const text = chosen.catalog.file.size <= 2 * 1024 * 1024 ? await chosen.catalog.file.text().catch(() => null) : null;
  const found = precheckImport({
    catalogBytes: chosen.catalog.file.size,
    catalogText: text,
    imageCount: chosen.images.length,
    totalBytes: chosen.catalog.file.size + chosen.images.reduce((sum, image) => sum + image.file.size, 0),
  });
  if (!found) return;
  if (found.problem === "over_cap") problem.value = capText(found.cap, found.limit, found.actual);
  else if (found.problem === "body_too_large") problem.value = t("admin.importCatalog.upload.tooBig", { limit: digits(formatBytes(found.limit, locale.value)), actual: digits(formatBytes(found.actual, locale.value)) });
  else problem.value = t("admin.importCatalog.upload.unreadable");
}

function worded(error: unknown): string {
  if (!(error instanceof CatalogImportRequestError)) return t("admin.importCatalog.errors.generic");
  if (error.network) return t("admin.importCatalog.errors.network");
  const { code, cap, limit, actual } = error.data;
  if (code === "import_over_cap" && cap && limit !== undefined && actual !== undefined) return capText(cap, limit, actual);
  if (code && te(`admin.importCatalog.errors.${code}`)) {
    const detail = error.data.issues?.map((issue) => `${te(`admin.importCatalog.errors.issues.${issue.code}`) ? t(`admin.importCatalog.errors.issues.${issue.code}`) : issue.code}${issue.path ? ` (${issue.path})` : ""}`);
    return [t(`admin.importCatalog.errors.${code}`), ...(detail ?? [])].join(" ");
  }
  return t("admin.importCatalog.errors.generic");
}

async function start() {
  if (!selection.value.catalog || problem.value) return;
  controller = new AbortController();
  sent.value = 0;
  total.value = 0;
  stage.value = "uploading";
  try {
    const result = await previewMutation.mutateAsync({
      selection: selection.value,
      hooks: {
        signal: controller.signal,
        onProgress: (done, all) => {
          sent.value = done;
          total.value = all;
        },
        onSent: () => {
          if (stage.value === "uploading") stage.value = "checking";
        },
      },
    });
    preview.value = result;
    stage.value = "preview";
  } catch (error) {
    if (error instanceof CatalogImportRequestError && error.aborted) return;
    errorText.value = worded(error);
    stage.value = "error";
  }
}

function backToUpload(clear = true) {
  controller?.abort();
  controller = null;
  if (clear) selection.value = { catalog: null, images: [], problem: null };
  problem.value = null;
  preview.value = null;
  stage.value = "select";
}
onBeforeUnmount(() => controller?.abort());
</script>

<template>
  <div class="flex flex-col gap-6">
    <AdminPageHeader :title="t('admin.importCatalog.title')" :icon="ADMIN_NAV_ICONS.import" />
    <p v-if="stage === 'select' || stage === 'uploading'" class="text-muted-foreground max-w-prose text-sm">{{ t("admin.importCatalog.intro") }}</p>

    <CatalogImportUpload
      v-if="stage === 'select' || stage === 'uploading'"
      :selection="selection"
      :uploading="stage === 'uploading'"
      :sent="sent"
      :total="total"
      :problem="problem"
      @pick="onPick"
      @start="start"
      @cancel="backToUpload()"
    />

    <div v-else-if="stage === 'checking'" class="grid gap-3">
      <CatalogImportWaiting :title="t('admin.importCatalog.checking.title')" :text="checkingText" />
      <div><button type="button" class="text-sm underline" data-testid="import-cancel" @click="backToUpload(false)">{{ t("admin.importCatalog.upload.cancel") }}</button></div>
    </div>

    <CatalogImportPreview v-else-if="stage === 'preview' && preview" :preview="preview" :files="fileMap" @start-over="backToUpload()" />

    <div v-else-if="stage === 'error'" class="grid gap-3 rounded-xl border p-6" role="alert" data-testid="import-error">
      <h2 class="font-medium">{{ t("admin.importCatalog.errors.title") }}</h2>
      <p class="text-muted-foreground text-sm">{{ errorText }}</p>
      <div><Button type="button" data-testid="import-try-again" @click="backToUpload(false)">{{ t("admin.importCatalog.errors.tryAgain") }}</Button></div>
    </div>
  </div>
</template>
