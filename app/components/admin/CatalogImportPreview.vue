<script setup lang="ts">
import { IconAlertTriangle, IconBan, IconCircleCheck, IconPencil, IconPlayerSkipForward } from "@tabler/icons-vue";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useImportReasonText } from "~/composables/admin/useImportReasonText";
import type { ImportPreview, ImportReason, ImportTaxonomyRecord } from "~~/shared/schemas/admin-catalog-import";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";

// The import preview (spec "Preview"): what a commit would do, written to nothing. Outcome tiles that also filter,
// one tab per kind with counts, a Heads-up tab, and "Not imported" with each reason and its JSON path. All text that
// comes from the file is rendered as plain text through interpolation.
const props = defineProps<{ preview: ImportPreview }>();
const emit = defineEmits<{ startOver: [] }>();

const { t, locale } = useI18n();
const reasonText = useImportReasonText();
const digitLocale = computed(() => (locale.value === "en" ? "en" : "fa"));
const num = (value: number) => toLocaleDigits(String(value), digitLocale.value);

type Kind = "perfumes" | "brands" | "scentNotes" | "occasions";
type Tile = "published" | "draft" | "skipped" | "leftOut";
const tab = ref<Kind | "headsUp">("brands");
const filter = ref<Tile | null>(null);

const leftOutCount = computed(() => props.preview.counts.perfumes.leftOut + props.preview.counts.brands.leftOut + props.preview.counts.scentNotes.leftOut + props.preview.counts.occasions.leftOut);
const tiles = computed(() => [
  { id: "published" as const, n: props.preview.counts.perfumes.published, icon: IconCircleCheck, tone: "text-emerald-600" },
  { id: "draft" as const, n: props.preview.counts.perfumes.draft, icon: IconPencil, tone: "text-amber-600" },
  { id: "skipped" as const, n: props.preview.counts.perfumes.skipped, icon: IconPlayerSkipForward, tone: "text-muted-foreground" },
  { id: "leftOut" as const, n: leftOutCount.value, icon: IconBan, tone: "text-destructive" },
]);

const records = computed<Record<Exclude<Kind, "perfumes">, ImportTaxonomyRecord[]>>(() => ({ brands: props.preview.brands, scentNotes: props.preview.scentNotes, occasions: props.preview.occasions }));
const tabKinds: Kind[] = ["perfumes", "brands", "scentNotes", "occasions"];
const tabCount = (kind: Kind) => (kind === "perfumes" ? 0 : records.value[kind].length);
// A tile narrows what is listed: with "left out" chosen only the not-imported records stay; the perfume tiles
// describe perfumes, which arrive with the perfume preview, so they leave the kind lists empty.
const shown = (kind: Exclude<Kind, "perfumes">) => (filter.value === null ? records.value[kind].filter((record) => record.outcome !== "left_out") : []);
const leftOutOf = (kind: Exclude<Kind, "perfumes">) => records.value[kind].filter((record) => record.outcome === "left_out");
const warningsOf = computed(() => [...props.preview.notices, ...Object.values(records.value).flatMap((list) => list.flatMap((record) => record.warnings))]);

const name = (record: ImportTaxonomyRecord) => (locale.value === "en" ? record.nameEn : (record.nameFa ?? record.nameEn)) ?? t("admin.importCatalog.preview.unnamed");
const other = (record: ImportTaxonomyRecord) => (locale.value === "en" ? record.nameFa : record.nameEn);
const noteOf = (record: ImportTaxonomyRecord) => record.warnings.map((warning) => reasonText(warning));
const reasonKey = (reason: ImportReason, index: number) => `${reason.code}-${reason.path}-${index}`;
</script>

<template>
  <div class="grid gap-5" data-testid="import-preview">
    <div>
      <h2 class="text-lg font-semibold">{{ t("admin.importCatalog.preview.heading") }}</h2>
      <p class="text-muted-foreground text-sm">{{ t("admin.importCatalog.preview.saved") }}</p>
    </div>

    <div class="grid grid-cols-2 gap-3 lg:grid-cols-4" role="group" :aria-label="t('admin.importCatalog.preview.filter')">
      <button
        v-for="tile in tiles"
        :key="tile.id"
        type="button"
        :aria-pressed="filter === tile.id"
        :data-testid="`import-tile-${tile.id}`"
        :class="['rounded-xl border p-4 text-start transition', filter === tile.id ? 'ring-primary ring-2' : 'hover:bg-muted/50']"
        @click="filter = filter === tile.id ? null : tile.id"
      >
        <component :is="tile.icon" :class="['size-5', tile.tone]" aria-hidden="true" />
        <p class="mt-2 text-2xl font-semibold tabular-nums">{{ num(tile.n) }}</p>
        <p class="text-muted-foreground text-sm">{{ t(`admin.importCatalog.preview.tiles.${tile.id}`) }}</p>
      </button>
    </div>

    <Tabs v-model="tab">
      <TabsList>
        <TabsTrigger v-for="kind in tabKinds" :key="kind" :value="kind" :data-testid="`import-tab-${kind}`">
          {{ t(`admin.importCatalog.preview.tabs.${kind}`) }} <span class="text-muted-foreground ms-1 tabular-nums">{{ num(tabCount(kind)) }}</span>
        </TabsTrigger>
        <TabsTrigger value="headsUp" data-testid="import-tab-headsUp">
          {{ t("admin.importCatalog.preview.tabs.headsUp") }} <span class="text-muted-foreground ms-1 tabular-nums">{{ num(warningsOf.length) }}</span>
        </TabsTrigger>
      </TabsList>

      <TabsContent value="perfumes" class="mt-4"><p class="text-muted-foreground text-sm">{{ t("admin.importCatalog.preview.none") }}</p></TabsContent>

      <TabsContent v-for="kind in (['brands', 'scentNotes', 'occasions'] as const)" :key="kind" :value="kind" class="mt-4 grid gap-6">
        <div class="rounded-xl border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>{{ t("admin.importCatalog.preview.name") }}</TableHead>
                <TableHead>{{ t("admin.importCatalog.preview.outcome") }}</TableHead>
                <TableHead>{{ t("admin.importCatalog.preview.notes") }}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow v-for="record in shown(kind)" :key="record.path" :data-testid="`import-row-${record.path}`">
                <TableCell>
                  <p class="font-medium">{{ name(record) }}</p>
                  <p v-if="other(record)" class="text-muted-foreground text-xs"><bdi>{{ other(record) }}</bdi></p>
                </TableCell>
                <TableCell><Badge :variant="record.outcome === 'create' ? 'default' : 'outline'">{{ t(`admin.importCatalog.preview.status.${record.outcome}`) }}</Badge></TableCell>
                <TableCell class="text-muted-foreground text-xs">
                  <p v-for="line in noteOf(record)" :key="line">{{ line }}</p>
                </TableCell>
              </TableRow>
              <TableRow v-if="!shown(kind).length"><TableCell colspan="3" class="text-muted-foreground text-sm">{{ t("admin.importCatalog.preview.none") }}</TableCell></TableRow>
            </TableBody>
          </Table>
        </div>
      </TabsContent>

      <TabsContent value="headsUp" class="mt-4">
        <ul v-if="warningsOf.length" class="divide-y rounded-xl border" data-testid="import-headsup">
          <li v-for="(warning, index) in warningsOf" :key="reasonKey(warning, index)" class="flex items-start gap-3 px-4 py-3 text-sm">
            <IconAlertTriangle class="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden="true" />
            <span>{{ reasonText(warning) }} <code class="text-muted-foreground text-xs" dir="ltr">{{ warning.path }}</code></span>
          </li>
        </ul>
        <p v-else class="text-muted-foreground text-sm">{{ t("admin.importCatalog.preview.noWarnings") }}</p>
      </TabsContent>
    </Tabs>

    <section v-if="leftOutCount && (filter === null || filter === 'leftOut')" class="grid gap-2" data-testid="import-not-imported">
      <h3 class="text-sm font-semibold">{{ t("admin.importCatalog.preview.notImported") }}</h3>
      <ul class="divide-y rounded-xl border">
        <template v-for="kind in (['brands', 'scentNotes', 'occasions'] as const)" :key="kind">
          <li v-for="record in leftOutOf(kind)" :key="record.path" class="grid gap-1 px-4 py-3 text-sm">
            <div class="flex items-center gap-2">
              <Badge variant="destructive">{{ t("admin.importCatalog.preview.status.left_out") }}</Badge>
              <span class="font-medium">{{ record.nameEn ?? t("admin.importCatalog.preview.unnamed") }}</span>
            </div>
            <p v-for="(reason, index) in record.reasons" :key="reasonKey(reason, index)" class="text-muted-foreground">
              <code class="text-xs" dir="ltr">{{ reason.path }}</code> — {{ reasonText(reason) }}
            </p>
          </li>
        </template>
      </ul>
    </section>

    <div class="bg-background sticky bottom-0 -mx-1 flex flex-wrap items-center gap-3 border-t px-1 py-3">
      <p class="text-muted-foreground me-auto text-sm">{{ props.preview.toCreate.total > 0 ? t("admin.importCatalog.preview.saved") : t("admin.importCatalog.preview.nothingToCreate") }}</p>
      <Button type="button" variant="outline" data-testid="import-start-over" @click="emit('startOver')">{{ t("admin.importCatalog.preview.startOver") }}</Button>
    </div>
  </div>
</template>
