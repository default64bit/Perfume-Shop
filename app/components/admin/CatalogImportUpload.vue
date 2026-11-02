<script setup lang="ts">
import { IconBraces, IconDownload, IconFolderOpen, IconPhoto, IconUpload } from "@tabler/icons-vue";
import { Button } from "@/components/ui/button";
import type { CatalogSelection } from "~/utils/catalog-import-files";
import { formatBytes } from "~/utils/catalog-import-files";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";

// The upload stage (spec "The Import page"): a drop zone with folder and file pickers, the chosen files with their
// sizes, and a real progress bar (bytes sent of total) once the upload starts. Nothing is sent until "Check the file".
const props = defineProps<{
  selection: CatalogSelection;
  uploading: boolean;
  sent: number;
  total: number;
  /** An already-worded problem with the selection (over a cap, no catalog...), shown before anything is uploaded. */
  problem: string | null;
}>();
const emit = defineEmits<{ pick: [files: File[]]; start: []; cancel: [] }>();

const { t, locale } = useI18n();
const digitLocale = computed(() => (locale.value === "en" ? "en" : "fa"));
const digits = (value: string) => toLocaleDigits(value, digitLocale.value);
const bytes = (n: number) => digits(formatBytes(n, locale.value));
const percent = computed(() => (props.total > 0 ? Math.min(100, Math.round((props.sent / props.total) * 100)) : 0));
const rows = computed(() => [...(props.selection.catalog ? [{ ...props.selection.catalog, json: true }] : []), ...props.selection.images.map((image) => ({ ...image, json: false }))]);
const hasFiles = computed(() => rows.value.length > 0);
const dragging = ref(false);
const howRules = ["names", "existing", "draft", "images", "strict", "template"] as const;

const folderInput = ref<HTMLInputElement | null>(null);
const filesInput = ref<HTMLInputElement | null>(null);
const onInput = (event: Event) => {
  const input = event.target as HTMLInputElement;
  emit("pick", [...(input.files ?? [])]);
  input.value = "";
};

/** Reads a dropped folder tree into files whose relative path is kept, as the folder picker does. */
async function filesFromEntry(entry: FileSystemEntry, base: string): Promise<File[]> {
  if (entry.isFile) {
    const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
    Object.defineProperty(file, "webkitRelativePath", { value: `${base}${file.name}` });
    return [file];
  }
  const reader = (entry as FileSystemDirectoryEntry).createReader();
  const children: FileSystemEntry[] = [];
  for (;;) {
    const batch = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
    if (!batch.length) break;
    children.push(...batch);
  }
  return (await Promise.all(children.map((child) => filesFromEntry(child, `${base}${entry.name}/`)))).flat();
}
async function onDrop(event: DragEvent) {
  dragging.value = false;
  const items = [...(event.dataTransfer?.items ?? [])].map((item) => item.webkitGetAsEntry?.()).filter((entry): entry is FileSystemEntry => !!entry);
  if (items.length) emit("pick", (await Promise.all(items.map((entry) => filesFromEntry(entry, "")))).flat());
  else emit("pick", [...(event.dataTransfer?.files ?? [])]);
}
</script>

<template>
  <div class="grid gap-4">
    <p v-if="problem && !uploading" class="border-destructive/50 text-destructive rounded-lg border p-3 text-sm" role="alert" data-testid="import-problem">{{ problem }}</p>

    <div
      v-if="!uploading"
      :class="['grid gap-4 rounded-xl border border-dashed p-8 text-center transition', dragging ? 'bg-muted/60 border-primary' : '']"
      data-testid="import-dropzone"
      @dragover.prevent="dragging = true"
      @dragleave="dragging = false"
      @drop.prevent="onDrop"
    >
      <div class="bg-muted text-muted-foreground mx-auto flex size-14 items-center justify-center rounded-2xl"><IconUpload class="size-7" aria-hidden="true" /></div>
      <h2 class="font-medium">{{ t("admin.importCatalog.upload.heading") }}</h2>
      <p class="text-muted-foreground mx-auto max-w-prose text-sm">{{ t("admin.importCatalog.upload.drop") }}</p>
      <div class="flex flex-wrap items-center justify-center gap-2">
        <Button type="button" @click="folderInput?.click()"><IconFolderOpen class="size-4" aria-hidden="true" />{{ t("admin.importCatalog.upload.folder") }}</Button>
        <Button type="button" variant="outline" @click="filesInput?.click()">{{ t("admin.importCatalog.upload.files") }}</Button>
      </div>
      <input ref="folderInput" type="file" class="sr-only" tabindex="-1" :aria-label="t('admin.importCatalog.upload.folder')" webkitdirectory multiple data-testid="import-folder-input" @change="onInput">
      <input ref="filesInput" type="file" class="sr-only" tabindex="-1" :aria-label="t('admin.importCatalog.upload.files')" multiple data-testid="import-files-input" @change="onInput">
      <p class="text-muted-foreground text-xs">{{ t("admin.importCatalog.upload.split") }}</p>

      <Button as-child variant="outline" data-testid="import-template">
        <!-- eslint-disable-next-line link-checker/valid-route, link-checker/valid-sitemap-link -->
        <a class="w-full max-w-2xs mx-auto" href="/api/v1/admin/catalog-import/template" download="catalog-import-template.json"><IconDownload class="size-4" aria-hidden="true" />{{ t("admin.importCatalog.template.download") }}</a>
      </Button>
    </div>

    <div v-if="uploading" class="grid gap-3 rounded-xl border p-6">
      <div class="flex items-baseline justify-between gap-3" role="status">
        <p class="font-medium">{{ t("admin.importCatalog.upload.sending") }}… <span class="text-muted-foreground text-sm tabular-nums">{{ t("admin.importCatalog.upload.sent", { sent: bytes(sent), total: bytes(total) }) }}</span></p>
      </div>
      <div class="bg-muted h-2 overflow-hidden rounded-full" role="progressbar" :aria-label="t('admin.importCatalog.upload.progress')" aria-valuemin="0" aria-valuemax="100" :aria-valuenow="percent">
        <div class="bg-primary h-full transition-all" :style="{ width: `${percent}%` }" />
      </div>
    </div>

    <details v-if="!uploading" class="rounded-xl border p-4 w-full" data-testid="import-how">
      <summary class="cursor-pointer text-sm font-medium">{{ t("admin.importCatalog.how.title") }}</summary>
      <ul class="text-muted-foreground mt-3 grid list-disc gap-2 ps-5 text-sm">
        <li v-for="rule in howRules" :key="rule">{{ t(`admin.importCatalog.how.${rule}`) }}</li>
      </ul>
    </details>

    <div v-if="hasFiles" class="grid gap-2 rounded-xl border p-4">
      <h2 class="text-sm font-semibold">{{ t("admin.importCatalog.upload.selected") }}</h2>
      <ul class="text-muted-foreground grid max-h-56 gap-1 overflow-auto text-sm" dir="ltr" data-testid="import-selected">
        <li v-for="row in rows" :key="row.path" class="flex items-center gap-2">
          <component :is="row.json ? IconBraces : IconPhoto" class="size-4 shrink-0" aria-hidden="true" />
          <span class="truncate">{{ row.path }}</span>
          <span class="ms-auto tabular-nums">{{ bytes(row.file.size) }}</span>
        </li>
      </ul>
    </div>

    <div class="flex flex-wrap items-center gap-2">
      <Button v-if="!uploading && hasFiles" type="button" :disabled="!!problem" data-testid="import-start" @click="emit('start')">{{ t("admin.importCatalog.upload.start") }}</Button>
      <Button v-if="uploading || hasFiles" type="button" variant="outline" data-testid="import-cancel" @click="emit('cancel')">{{ t("admin.importCatalog.upload.cancel") }}</Button>
    </div>
  </div>
</template>
