<script setup lang="ts">
import { messageKey } from "~~/shared/utils/message-key";
import { IconAlertTriangle, IconBan, IconCircleCheck, IconCopy, IconPlayerSkipForward, IconRefresh } from "@tabler/icons-vue";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useImportReasonText } from "~/composables/admin/useImportReasonText";
import type { ImportResultEntry, ImportResults } from "~~/shared/schemas/admin-catalog-import";
import { localizedPath } from "~~/shared/utils/locale-path";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";

// The results of a commit (spec "The Import page"): four counts and a fifth, "not attempted", only above zero; one row
// per created record with an Open link, and each failed record with its reason and the request id. File text is plain text.
const props = defineProps<{ results: ImportResults }>();
const emit = defineEmits<{ again: [] }>();

const { t, locale } = useI18n();
const reasonText = useImportReasonText();
const digitLocale = computed(() => (locale.value === "en" ? "en" : "fa"));
const num = (value: number) => toLocaleDigits(String(value), digitLocale.value);
const localePath = (path: string) => localizedPath(path, digitLocale.value);

const totals = computed(() => props.results.totals);
const tiles = computed(() => [
  { id: "created", n: totals.value.created, icon: IconCircleCheck, tone: "text-emerald-600" },
  { id: "skipped", n: totals.value.skipped + totals.value.reused, icon: IconPlayerSkipForward, tone: "text-muted-foreground" },
  { id: "leftOut", n: totals.value.leftOut, icon: IconBan, tone: "text-destructive" },
  { id: "failed", n: totals.value.failed, icon: IconAlertTriangle, tone: "text-destructive" },
  ...(totals.value.notAttempted > 0 ? [{ id: "notAttempted", n: totals.value.notAttempted, icon: IconRefresh, tone: "text-amber-600" }] : []),
]);
const created = computed(() => props.results.entries.filter((entry) => entry.outcome === "created"));
const problems = computed(() => props.results.entries.filter((entry) => entry.outcome === "failed" || entry.outcome === "not_attempted"));

/** Brands, notes and occasions open their list narrowed to the record's name; a perfume opens its own page. */
function openLink(entry: ImportResultEntry): string {
  if (entry.kind === "perfume") return localePath(`/admin/products/${entry.id}`);
  const list = { brand: "brands", "scent-note": "scent-notes", occasion: "occasions" }[entry.kind];
  return `${localePath(`/admin/${list}`)}?q=${encodeURIComponent(entry.nameEn ?? "")}`;
}
const reasonOf = (entry: ImportResultEntry) =>
  entry.reason?.code === "not_attempted" ? t(`admin.importCatalog.results.${messageKey(`notAttempted_${entry.reason.params.reason}`)}`) : entry.reason ? reasonText(entry.reason) : "";
</script>

<template>
  <div class="grid gap-6" data-testid="import-results">
    <section class="grid gap-3">
      <h2 class="text-lg font-semibold">{{ t("admin.importCatalog.results.heading") }}</h2>
      <ul class="grid grid-cols-2 gap-3 md:grid-cols-5">
        <li v-for="tile in tiles" :key="tile.id" class="flex items-center gap-3 rounded-xl border p-4" :data-testid="`import-result-${tile.id}`">
          <component :is="tile.icon" :class="['size-6 shrink-0', tile.tone]" aria-hidden="true" />
          <div>
            <p class="text-2xl font-semibold tabular-nums">{{ num(tile.n) }}</p>
            <p class="text-muted-foreground text-sm">{{ t(`admin.importCatalog.results.tiles.${tile.id}`) }}</p>
          </div>
        </li>
      </ul>
    </section>

    <section v-if="problems.length" class="grid gap-2" data-testid="import-result-problems">
      <h3 class="text-sm font-semibold">{{ t("admin.importCatalog.results.problems") }}</h3>
      <ul class="divide-y rounded-xl border">
        <li v-for="entry in problems" :key="entry.path" class="grid gap-1 px-4 py-3 text-sm">
          <div class="flex flex-wrap items-center gap-2">
            <Badge variant="destructive">{{ t(`admin.importCatalog.results.${messageKey(`status_${entry.outcome}`)}`) }}</Badge>
            <span class="font-medium">{{ entry.nameEn ?? t("admin.importCatalog.preview.unnamed") }}</span>
            <code class="text-muted-foreground text-xs" dir="ltr">{{ entry.path }}</code>
          </div>
          <p class="text-muted-foreground">{{ reasonOf(entry) }}</p>
          <p v-if="entry.outcome === 'failed'" class="text-muted-foreground flex items-center gap-1 text-xs">
            <IconCopy class="size-3" aria-hidden="true" />{{ t("admin.importCatalog.results.requestId") }} <code dir="ltr">{{ results.requestId }}</code>
          </p>
        </li>
      </ul>
      <p class="text-muted-foreground text-sm">{{ t("admin.importCatalog.results.retry") }}</p>
    </section>

    <section class="grid gap-2" data-testid="import-created-list">
      <h3 class="text-sm font-semibold">{{ t("admin.importCatalog.results.created") }}</h3>
      <p v-if="!created.length" class="text-muted-foreground text-sm">{{ t("admin.importCatalog.results.nothingCreated") }}</p>
      <ul v-else class="divide-y rounded-xl border">
        <li v-for="entry in created" :key="entry.path" class="flex flex-wrap items-center gap-2 px-4 py-3 text-sm" :data-testid="`import-created-${entry.path}`">
          <IconCircleCheck class="size-4 text-emerald-600" aria-hidden="true" />
          <Badge variant="outline">{{ t(`admin.importCatalog.kinds.${messageKey(entry.kind)}`) }}</Badge>
          <span class="font-medium">{{ entry.nameEn }}</span>
          <Badge v-if="entry.status" variant="secondary">{{ t(`admin.importCatalog.preview.${messageKey(`status_${entry.status}`)}`) }}</Badge>
          <NuxtLink :to="openLink(entry)" class="ms-auto underline-offset-4 hover:underline">{{ t("admin.importCatalog.results.open") }}</NuxtLink>
        </li>
      </ul>
    </section>

    <div><Button type="button" data-testid="import-again" @click="emit('again')">{{ t("admin.importCatalog.results.again") }}</Button></div>
  </div>
</template>
