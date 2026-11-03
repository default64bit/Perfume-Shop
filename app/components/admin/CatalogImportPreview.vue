<script setup lang="ts">
import { messageKey } from "~~/shared/utils/message-key";
import { IconAlertTriangle, IconBan, IconCheck, IconChevronDown, IconCircleCheck, IconPencil, IconPlayerSkipForward, IconX } from "@tabler/icons-vue";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useImportReasonText } from "~/composables/admin/useImportReasonText";
import type { ImportPerfumeRecord, ImportPreview, ImportReason, ImportRequirement, ImportTaxonomyRecord } from "~~/shared/schemas/admin-catalog-import";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { formatToman } from "~~/shared/utils/mega-menu";

// The import preview (spec "Preview"): what a commit would do, written to nothing. Outcome tiles that also filter,
// one tab per kind with counts, a Heads-up tab, and "Not imported" with each reason and its JSON path. All text that
// comes from the file is rendered as plain text through interpolation.
// Thumbnails come from the browser's own `File` objects (the server returns no image bytes), found by the path the JSON names.
const props = withDefaults(defineProps<{ preview: ImportPreview; files?: ReadonlyMap<string, File>; canCommit?: boolean }>(), { files: () => new Map(), canCommit: true });
const emit = defineEmits<{ startOver: []; confirm: [] }>();

const { t, te, locale } = useI18n();
const reasonText = useImportReasonText();
const digitLocale = computed(() => (locale.value === "en" ? "en" : "fa"));
const num = (value: number) => toLocaleDigits(String(value), digitLocale.value);

type Kind = "perfumes" | "brands" | "scentNotes" | "occasions";
type Tile = "published" | "draft" | "skipped" | "leftOut";
const tab = ref<Kind | "headsUp">(props.preview.perfumes.length ? "perfumes" : "brands");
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
const tabCount = (kind: Kind) => (kind === "perfumes" ? props.preview.perfumes.length : records.value[kind].length);
// A tile narrows what is listed: with "left out" chosen only the not-imported records stay; the perfume tiles
// describe perfumes, so they leave the brand, note and occasion lists empty.
const shown = (kind: Exclude<Kind, "perfumes">) => (filter.value === null ? records.value[kind].filter((record) => record.outcome !== "left_out") : []);
const leftOutOf = (kind: Exclude<Kind, "perfumes">) => records.value[kind].filter((record) => record.outcome === "left_out");
const perfumesShown = computed(() => {
  const all = props.preview.perfumes;
  if (filter.value === null) return all.filter((perfume) => perfume.outcome !== "left_out");
  const wanted = { published: "published", draft: "draft", skipped: "skipped", leftOut: "left_out" }[filter.value];
  return wanted === "left_out" ? [] : all.filter((perfume) => perfume.outcome === wanted);
});
const notImportedPerfumes = computed(() => props.preview.perfumes.filter((perfume) => perfume.outcome === "left_out" || perfume.outcome === "skipped"));
const warningsOf = computed(() => [
  ...props.preview.notices,
  ...props.preview.perfumes.flatMap((perfume) => perfume.warnings),
  ...Object.values(records.value).flatMap((list) => list.flatMap((record) => record.warnings)),
]);

const expanded = ref(new Set<string>());
const toggle = (path: string) => {
  const next = new Set(expanded.value);
  if (!next.delete(path)) next.add(path);
  expanded.value = next;
};
const size = (ml: number) => t("admin.importCatalog.preview.ml", { n: num(ml) });
const money = (value: number) => t("admin.importCatalog.preview.fromPrice", { amount: formatToman(value, digitLocale.value) });

// One object URL per shown thumbnail, released when the preview goes away.
const urls = new Map<string, string>();
const thumbnail = (perfume: ImportPerfumeRecord) => {
  const primary = perfume.images.find((image) => image.primary);
  const file = primary ? props.files.get(primary.file) : undefined;
  if (!file || !import.meta.client) return null;
  if (!urls.has(primary!.file)) urls.set(primary!.file, URL.createObjectURL(file));
  return urls.get(primary!.file)!;
};
onBeforeUnmount(() => urls.forEach((url) => URL.revokeObjectURL(url)));

const perfumeName = (perfume: ImportPerfumeRecord) => (locale.value === "en" ? perfume.nameEn : (perfume.nameFa ?? perfume.nameEn)) ?? perfume.slug ?? t("admin.importCatalog.preview.unnamed");
const perfumeOther = (perfume: ImportPerfumeRecord) => (locale.value === "en" ? perfume.nameFa : perfume.nameEn);
const statusIcon = { published: IconCircleCheck, draft: IconPencil, skipped: IconPlayerSkipForward, left_out: IconBan } as const;
const statusVariant = { published: "default", draft: "secondary", skipped: "outline", left_out: "destructive" } as const;

/** The detail of a miss in words: `images.0.altEn` is "Image 1: English alt text"; prices name the missing sizes. */
function detailOf(requirement: ImportRequirement): string[] {
  const field = (name: string) => (te(`admin.importCatalog.preview.fieldNames.${name}`) ? t(`admin.importCatalog.preview.fieldNames.${name}`) : name);
  if (requirement.key === "prices") return (requirement.params.missing ?? []).map((ml) => size(ml));
  return (requirement.params.fields ?? []).map((path) => {
    const parts = path.split(".");
    if ((parts[0] === "images" || parts[0] === "detailRows") && parts.length === 3) return `${t(`admin.importCatalog.preview.fieldNames.${parts[0] === "images" ? "image" : "row"}`)} ${num(Number(parts[1]) + 1)}: ${field(parts[2]!)}`;
    return field(parts[0]!);
  });
}
const breakdown = computed(() => {
  const toCreate = props.preview.toCreate;
  return t("admin.importCatalog.preview.breakdown", { perfumes: num(toCreate.perfumes), brands: num(toCreate.brands), notes: num(toCreate.scentNotes), occasions: num(toCreate.occasions) });
});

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

      <TabsContent value="perfumes" class="mt-4">
        <div class="rounded-xl border">
          <Table data-testid="import-perfumes">
            <TableHeader>
              <TableRow>
                <TableHead class="w-16"><span class="sr-only">{{ t("admin.importCatalog.upload.heading") }}</span></TableHead>
                <TableHead>{{ t("admin.importCatalog.preview.perfumeName") }}</TableHead>
                <TableHead>{{ t("admin.importCatalog.preview.brand") }}</TableHead>
                <TableHead>{{ t("admin.importCatalog.preview.outcome") }}</TableHead>
                <TableHead>{{ t("admin.importCatalog.preview.price") }}</TableHead>
                <TableHead class="w-10"><span class="sr-only">{{ t("admin.importCatalog.preview.expand") }}</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <template v-for="perfume in perfumesShown" :key="perfume.path">
                <TableRow :data-testid="`import-perfume-${perfume.path}`">
                  <TableCell>
                    <img v-if="thumbnail(perfume)" :src="thumbnail(perfume)!" alt="" class="size-12 rounded-md border object-cover" >
                    <div v-else class="bg-muted size-12 rounded-md border" aria-hidden="true" />
                  </TableCell>
                  <TableCell>
                    <p class="font-medium">{{ perfumeName(perfume) }}</p>
                    <p v-if="perfumeOther(perfume)" class="text-muted-foreground text-xs"><bdi>{{ perfumeOther(perfume) }}</bdi></p>
                    <p class="text-muted-foreground text-xs"><code dir="ltr">{{ perfume.slug }}</code> <span v-if="perfume.slugDerived">· {{ t("admin.importCatalog.preview.slugFromName") }}</span></p>
                  </TableCell>
                  <TableCell>
                    <span v-if="perfume.brand">{{ perfume.brand.name }} <Badge v-if="perfume.brand.isNew" variant="outline" class="ms-1">{{ t("admin.importCatalog.preview.newBrand") }}</Badge></span>
                    <span v-else class="text-muted-foreground">—</span>
                  </TableCell>
                  <TableCell>
                    <Badge :variant="statusVariant[perfume.outcome]" class="gap-1"><component :is="statusIcon[perfume.outcome]" class="size-3.5" aria-hidden="true" />{{ t(`admin.importCatalog.preview.${messageKey(`status_${perfume.outcome}`)}`) }}</Badge>
                  </TableCell>
                  <TableCell class="tabular-nums">{{ perfume.lowestPrice !== null ? money(perfume.lowestPrice) : t("admin.importCatalog.preview.noPrice") }}</TableCell>
                  <TableCell>
                    <button
                      type="button"
                      class="hover:bg-muted rounded-md p-1"
                      :aria-expanded="expanded.has(perfume.path)"
                      :aria-label="expanded.has(perfume.path) ? t('admin.importCatalog.preview.collapse') : t('admin.importCatalog.preview.expand')"
                      :data-testid="`import-expand-${perfume.path}`"
                      @click="toggle(perfume.path)"
                    >
                      <IconChevronDown :class="['size-4 transition', expanded.has(perfume.path) ? 'rotate-180' : '']" aria-hidden="true" />
                    </button>
                  </TableCell>
                </TableRow>
                <TableRow v-if="expanded.has(perfume.path)" :data-testid="`import-detail-${perfume.path}`">
                  <TableCell colspan="6" class="bg-muted/30">
                    <div class="grid gap-4 py-2 md:grid-cols-2">
                      <div>
                        <h4 class="mb-2 text-sm font-semibold">{{ t("admin.importCatalog.preview.checklist") }}</h4>
                        <ul class="grid gap-1 text-sm">
                          <li v-for="requirement in perfume.requirements" :key="requirement.key" class="flex items-start gap-2" :data-testid="`import-req-${requirement.key}`">
                            <component :is="requirement.met ? IconCheck : IconX" :class="['mt-0.5 size-4 shrink-0', requirement.met ? 'text-emerald-600' : 'text-amber-600']" aria-hidden="true" />
                            <span>
                              {{ t(`admin.importCatalog.preview.requirements.${requirement.key}`) }}
                              <span class="sr-only">— {{ requirement.met ? t("admin.importCatalog.preview.met") : t("admin.importCatalog.preview.unmet") }}</span>
                              <span v-if="!requirement.met && detailOf(requirement).length" class="text-muted-foreground block text-xs">{{ detailOf(requirement).join(locale === "en" ? ", " : "، ") }}</span>
                            </span>
                          </li>
                        </ul>
                      </div>
                      <div class="grid content-start gap-3 text-sm">
                        <div>
                          <h4 class="mb-2 text-sm font-semibold">{{ t("admin.importCatalog.preview.prices") }}</h4>
                          <ul v-if="Object.keys(perfume.prices).length" class="grid gap-1 tabular-nums">
                            <li v-for="(price, ml) in perfume.prices" :key="ml" class="flex justify-between gap-4"><span>{{ size(Number(ml)) }}</span><span>{{ money(price) }}</span></li>
                          </ul>
                          <p v-else class="text-muted-foreground">{{ t("admin.importCatalog.preview.noPrices") }}</p>
                        </div>
                        <p class="text-muted-foreground">{{ t("admin.importCatalog.preview.images", { count: num(perfume.images.length) }) }} · {{ t("admin.importCatalog.preview.rows", { count: num(perfume.detailRowCount) }) }}</p>
                        <p v-for="(line, index) in perfume.warnings" :key="reasonKey(line, index)" class="text-muted-foreground text-xs">{{ reasonText(line) }}</p>
                      </div>
                    </div>
                  </TableCell>
                </TableRow>
              </template>
              <TableRow v-if="!perfumesShown.length"><TableCell colspan="6" class="text-muted-foreground text-sm">{{ t("admin.importCatalog.preview.none") }}</TableCell></TableRow>
            </TableBody>
          </Table>
        </div>
      </TabsContent>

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
                <TableCell><Badge :variant="record.outcome === 'create' ? 'default' : 'outline'">{{ t(`admin.importCatalog.preview.status.${messageKey(record.outcome)}`) }}</Badge></TableCell>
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

    <section v-if="(leftOutCount || notImportedPerfumes.length) && (filter === null || filter === 'leftOut' || filter === 'skipped')" class="grid gap-2" data-testid="import-not-imported">
      <h3 class="text-sm font-semibold">{{ t("admin.importCatalog.preview.notImported") }}</h3>
      <ul class="divide-y rounded-xl border">
        <li v-for="perfume in notImportedPerfumes" :key="perfume.path" class="grid gap-1 px-4 py-3 text-sm" :data-testid="`import-notimported-${perfume.path}`">
          <div class="flex items-center gap-2">
            <Badge :variant="statusVariant[perfume.outcome]">{{ t(`admin.importCatalog.preview.${messageKey(`status_${perfume.outcome}`)}`) }}</Badge>
            <span class="font-medium">{{ perfumeName(perfume) }}</span>
          </div>
          <p v-for="(reason, index) in perfume.reasons" :key="reasonKey(reason, index)" class="text-muted-foreground">
            <code class="text-xs" dir="ltr">{{ reason.path || perfume.path }}</code> — {{ reasonText(reason) }}
          </p>
        </li>
        <template v-for="kind in (['brands', 'scentNotes', 'occasions'] as const)" :key="kind">
          <li v-for="record in leftOutOf(kind)" :key="record.path" class="grid gap-1 px-4 py-3 text-sm">
            <div class="flex items-center gap-2">
              <Badge variant="destructive">{{ t("admin.importCatalog.preview.status.leftOut") }}</Badge>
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
      <p class="text-muted-foreground me-auto text-sm" data-testid="import-bar-text">
        <template v-if="props.preview.toCreate.total > 0">{{ breakdown }}<br >{{ t("admin.importCatalog.preview.saved") }}</template>
        <template v-else>{{ t("admin.importCatalog.preview.nothingToCreate") }}</template>
      </p>
      <Button type="button" variant="outline" data-testid="import-start-over" @click="emit('startOver')">{{ t("admin.importCatalog.preview.startOver") }}</Button>
      <Button type="button" data-testid="import-create" :disabled="props.preview.toCreate.total === 0 || !props.canCommit" @click="emit('confirm')">{{ t("admin.importCatalog.preview.createButton", { count: num(props.preview.toCreate.total) }) }}</Button>
    </div>
  </div>
</template>
