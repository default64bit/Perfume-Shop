<script setup lang="ts">
import { announce } from "@atlaskit/pragmatic-drag-and-drop-live-region";
import { IconExternalLink, IconGripVertical, IconMessageQuestion, IconPlus } from "@tabler/icons-vue";
import { toast } from "vue-sonner";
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
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import AdminCardList from "~/components/admin/AdminCardList.vue";
import AdminEmptyState from "~/components/admin/AdminEmptyState.vue";
import AdminRowCard from "~/components/admin/AdminRowCard.vue";
import AdminViewSwitch from "~/components/admin/AdminViewSwitch.vue";
import type { AdminCardFact, AdminListView } from "~/components/admin/admin-list-view";
import FaqFormDialog from "~/components/admin/FaqFormDialog.vue";
import FaqRowActions from "~/components/admin/FaqRowActions.vue";
import FaqSortableItem from "~/components/admin/FaqSortableItem.vue";
import { currentContentOf, useAdminFaqs, useFaqMutations } from "~/composables/admin/useAdminShopContent";
import { useSortableMonitor } from "~/composables/admin/useSortableItem";
import type { AdminFaq, AdminFaqList } from "~~/shared/schemas/admin-shop-content";
import { parseApiError } from "~~/shared/utils/api-error-client";
import { formatDate } from "~~/shared/utils/format-date";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { localizedPath } from "~~/shared/utils/locale-path";
import { moveItem, placeNextTo, type MoveDirection, type Placement } from "~~/shared/utils/sortable";

// The FAQ tab (admin-shop-content spec "FAQ tab"): every entry in public order, with no pagination or search, as a
// table or as cards (page memory only). Entries are reordered by their grip (ADR-0032) or the Move menu, and every move
// saves the complete order at once: the new order shows immediately, the controls wait for the answer, and a failure
// puts the previous order back (a stale one shows the server's). Add and Edit share one dialog.
const emit = defineEmits<{ dirty: [value: boolean] }>();
const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const num = (value: number) => toLocaleDigits(String(value), digits.value);
const query = useAdminFaqs();
const mutations = useFaqMutations();
const items = computed(() => query.data.value?.items ?? []);
const view = ref<AdminListView>("table");

const own = computed(() => digits.value);
const other = computed(() => (own.value === "en" ? "fa" : "en"));
const dirOf = (language: "fa" | "en") => (language === "fa" ? "rtl" : "ltr");
const questionOf = (faq: AdminFaq, language: "fa" | "en") => (language === "en" ? faq.questionEn : faq.questionFa);
const answerOf = (faq: AdminFaq, language: "fa" | "en") => (language === "en" ? faq.answerEn : faq.answerFa);
const facts = (faq: AdminFaq): AdminCardFact[] => [{ label: t("admin.shopContent.faq.columns.updated"), value: formatDate(faq.updatedAt, digits.value) }];
const homePath = (language: "fa" | "en") => `${localizedPath("/", language)}#faq`;

// --- Add and edit -------------------------------------------------------------------------------------------------
const formOpen = ref(false);
const editing = ref<AdminFaq | null>(null);
const openForm = (faq: AdminFaq | null) => {
  editing.value = faq;
  formOpen.value = true;
};
const formDirty = ref(false);
watch(formDirty, (value) => emit("dirty", value), { immediate: true });

// --- Delete -------------------------------------------------------------------------------------------------------
// `deleting` outlives the dialog's closing: the confirm button closes the dialog before its click handler runs.
const deleting = ref<AdminFaq | null>(null);
const deleteOpen = ref(false);
const askDelete = (faq: AdminFaq) => {
  deleting.value = faq;
  deleteOpen.value = true;
};
async function confirmDelete() {
  const faq = deleting.value;
  if (!faq) return;
  try {
    await mutations.remove.mutateAsync(faq.id);
    toast.success(t("admin.shopContent.faq.toast.deleted"));
  } catch (failure) {
    const api = parseApiError(failure);
    // Already deleted by someone else: the list reloads either way.
    if (api.status === 404) toast.success(t("admin.shopContent.faq.toast.deleted"));
    else if (![401, 403].includes(api.status ?? 0)) toast.error(t("admin.shopContent.faq.toast.deleteFailed"));
  } finally {
    deleting.value = null;
  }
}

// --- Reorder ------------------------------------------------------------------------------------------------------
const status = ref("");
const reordering = computed(() => mutations.reorder.isPending.value);
const canReorder = computed(() => !reordering.value && items.value.length > 1);

/** Shows `next` at once, announces the move, then saves the complete order. */
async function saveOrder(next: AdminFaq[], moved: AdminFaq, position: number, viaDrag: boolean) {
  const previous: AdminFaqList = { items: items.value };
  mutations.showOrder(next);
  const message = t("admin.shopContent.faq.move.moved", { question: questionOf(moved, own.value), position: num(position), total: num(next.length) });
  if (viaDrag) announce(message);
  else status.value = message;
  try {
    await mutations.reorder.mutateAsync(next.map((faq) => faq.id));
  } catch (failure) {
    const api = parseApiError(failure);
    const current = api.code === "stale_order" ? currentContentOf<AdminFaqList>(failure) : null;
    if (current) {
      mutations.restore(current);
      toast.error(t("admin.shopContent.faq.toast.staleOrder"));
      return;
    }
    mutations.restore(previous);
    if (![401, 403].includes(api.status ?? 0)) toast.error(t("admin.shopContent.faq.toast.reorderFailed"));
  }
}

/** Reorders through the item keys only, so the cached entries keep their own shape. */
function arrange(result: { items: { key: string }[]; position: number } | null, movedId: string, viaDrag: boolean) {
  if (!result) return;
  const byId = new Map(items.value.map((faq) => [faq.id, faq]));
  const moved = byId.get(movedId);
  if (moved) void saveOrder(result.items.map(({ key }) => byId.get(key)!), moved, result.position, viaDrag);
}
const keys = () => items.value.map((faq) => ({ key: faq.id }));
function move(faq: AdminFaq, direction: MoveDirection) {
  if (canReorder.value) arrange(moveItem(keys(), faq.id, direction), faq.id, false);
}
useSortableMonitor(
  (sourceKey: string, targetKey: string, placement: Placement) => arrange(placeNextTo(keys(), sourceKey, targetKey, placement), sourceKey, true),
  () => canReorder.value,
);

const GRIP = "text-muted-foreground hover:bg-accent focus-visible:ring-ring inline-flex size-8 cursor-grab touch-none items-center justify-center rounded-md focus-visible:ring-2 focus-visible:outline-none active:cursor-grabbing disabled:cursor-not-allowed disabled:opacity-50";
</script>

<template>
  <div class="grid grid-cols-1 gap-4" data-slot="faq-tab">
    <div v-if="query.isError.value && !query.data.value" class="grid justify-items-start gap-2 rounded-lg border p-4 text-sm" role="alert" data-slot="faq-error">
      <p>{{ t("admin.shopContent.faq.loadError") }}</p>
      <Button type="button" variant="outline" size="sm" @click="query.refetch()">{{ t("admin.shopContent.retry") }}</Button>
    </div>
    <div v-else-if="!query.data.value" class="grid gap-2" aria-busy="true" data-slot="faq-skeleton">
      <Skeleton v-for="n in 5" :key="n" class="h-12 w-full" />
    </div>
    <AdminEmptyState v-else-if="items.length === 0" :icon="IconMessageQuestion" :title="t('admin.shopContent.faq.empty.title')" :description="t('admin.shopContent.faq.empty.description')">
      <template #actions>
        <Button type="button" data-slot="faq-add" @click="openForm(null)"><IconPlus aria-hidden="true" />{{ t("admin.shopContent.faq.add") }}</Button>
      </template>
    </AdminEmptyState>
    <template v-else>
      <div class="grid gap-2">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="text-lg font-semibold">{{ t("admin.shopContent.faq.title") }}</h2>
          <div class="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
            <a v-for="language in ['fa', 'en'] as const" :key="language" :href="homePath(language)" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 underline underline-offset-4" :data-slot="`view-page-${language}`">
              {{ t(`admin.shopContent.viewPage.${language}`) }}
              <IconExternalLink class="size-4" aria-hidden="true" />
            </a>
          </div>
        </div>
        <p class="text-muted-foreground text-sm">
          {{ t("admin.shopContent.faq.description") }}
          <span data-slot="faq-count">{{ t("admin.shopContent.faq.count", { count: num(items.length) }, items.length) }}</span>
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-2" data-slot="faq-toolbar">
        <Button type="button" data-slot="faq-add" @click="openForm(null)"><IconPlus aria-hidden="true" />{{ t("admin.shopContent.faq.add") }}</Button>
        <AdminViewSwitch v-model="view" />
      </div>

      <AdminCardList v-if="view === 'cards'" layout="list" unpaged :label="t('admin.shopContent.faq.title')" :items="items" :total="items.length" :page-size="items.length">
        <template #default="{ item }">
          <FaqSortableItem as="div" class="w-full" :item-key="item.id" :enabled="canReorder">
            <AdminRowCard :title="questionOf(item, own)" :facts="facts(item)">
              <template #leading>
                <button type="button" data-slot="faq-grip" :class="GRIP" :disabled="!canReorder" :aria-label="t('admin.shopContent.faq.grip', { question: questionOf(item, own) })">
                  <IconGripVertical class="size-4" aria-hidden="true" />
                </button>
              </template>
              <template #media>
                <span class="text-sm font-semibold" data-slot="faq-position">{{ num(item.position) }}</span>
              </template>
              <p class="text-muted-foreground line-clamp-2 text-sm whitespace-pre-line" :dir="dirOf(own)">{{ answerOf(item, own) }}</p>
              <template #actions>
                <FaqRowActions :question="questionOf(item, own)" :position="item.position" :total="items.length" :move-disabled="!canReorder" @move="move(item, $event)" @edit="openForm(item)" @delete="askDelete(item)" />
              </template>
            </AdminRowCard>
          </FaqSortableItem>
        </template>
      </AdminCardList>
      <div v-else class="rounded-md border">
        <Table>
          <TableCaption class="sr-only">{{ t("admin.shopContent.faq.title") }}</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead class="w-10"><span class="sr-only">{{ t("admin.shopContent.faq.columns.grip") }}</span></TableHead>
              <TableHead class="w-10">{{ t("admin.shopContent.faq.columns.position") }}</TableHead>
              <TableHead>{{ t("admin.shopContent.faq.columns.question") }}</TableHead>
              <TableHead>{{ t("admin.shopContent.faq.columns.answer") }}</TableHead>
              <TableHead>{{ t("admin.shopContent.faq.columns.updated") }}</TableHead>
              <TableHead class="text-end">{{ t("admin.shopContent.faq.columns.actions") }}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            <FaqSortableItem v-for="faq in items" :key="faq.id" as="tr" :item-key="faq.id" :enabled="canReorder">
              <TableCell>
                <button type="button" data-slot="faq-grip" :class="GRIP" :disabled="!canReorder" :aria-label="t('admin.shopContent.faq.grip', { question: questionOf(faq, own) })">
                  <IconGripVertical class="size-4" aria-hidden="true" />
                </button>
              </TableCell>
              <TableCell class="tabular-nums" data-slot="faq-position">{{ num(faq.position) }}</TableCell>
              <TableCell class="max-w-xs whitespace-normal">
                <div class="grid gap-0.5">
                  <span class="font-medium" :dir="dirOf(own)" :lang="own" data-slot="faq-question">{{ questionOf(faq, own) }}</span>
                  <span class="text-muted-foreground text-xs" :dir="dirOf(other)" :lang="other">{{ questionOf(faq, other) }}</span>
                </div>
              </TableCell>
              <TableCell class="max-w-md whitespace-normal">
                <p class="text-muted-foreground line-clamp-2 whitespace-pre-line" :dir="dirOf(own)" :lang="own">{{ answerOf(faq, own) }}</p>
              </TableCell>
              <TableCell class="whitespace-nowrap">{{ formatDate(faq.updatedAt, digits) }}</TableCell>
              <TableCell>
                <FaqRowActions :question="questionOf(faq, own)" :position="faq.position" :total="items.length" :move-disabled="!canReorder" @move="move(faq, $event)" @edit="openForm(faq)" @delete="askDelete(faq)" />
              </TableCell>
            </FaqSortableItem>
          </TableBody>
        </Table>
      </div>
    </template>
    <p role="status" class="sr-only" data-slot="faq-status">{{ status }}</p>

    <FaqFormDialog v-model:open="formOpen" :faq="editing" @dirty="formDirty = $event" />

    <AlertDialog v-model:open="deleteOpen">
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{{ t("admin.shopContent.faq.deleteDialog.title") }}</AlertDialogTitle>
          <AlertDialogDescription>{{ t("admin.shopContent.faq.deleteDialog.description", { question: deleting ? questionOf(deleting, own) : "" }) }}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{{ t("admin.shopContent.faq.deleteDialog.cancel") }}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" data-slot="faq-delete-confirm" @click="confirmDelete">{{ t("admin.shopContent.faq.deleteDialog.confirm") }}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>
</template>
