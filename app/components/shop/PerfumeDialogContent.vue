<script setup lang="ts">
import { IconX } from "@tabler/icons-vue";
import { DialogClose, DialogTitle } from "@/components/ui/dialog";

// What the product dialog shows for one perfume: the shared perfume view with the dialog title as its
// heading, a skeleton while it loads, and a short error with Retry. It is mounted only while the dialog
// is open, so the detail is fetched (under the dedicated page's query key) only then. Its data layer
// decides what a stale card means: a renamed slug is corrected in place, a perfume that is no longer
// public becomes a full page load so the server answers the real 404. It never shows a client-only
// not-found state. It sets the document title while open and emits no other SEO tags.
const props = defineProps<{ slug: string }>();

const { t, locale } = useI18n();
const dialog = usePerfumeDialog();
const { query, detail, notFound } = usePerfumeDetail(toRef(props, "slug"));
const lang = computed(() => (locale.value === "en" ? "en" : "fa"));

watch(
  () => detail.value?.slug,
  (canonical) => {
    if (canonical && canonical !== props.slug) dialog.replaceSlug(canonical);
  },
);
watch(
  notFound,
  (missing) => {
    if (missing) dialog.reloadForServerAnswer();
  },
  { immediate: true },
);

useHead({ title: () => (detail.value ? detail.value.name[lang.value] || detail.value.name.fa : undefined) });
</script>

<template>
  <PerfumeDetailView v-if="detail" :detail="detail" :heading-tag="DialogTitle">
    <template #close>
      <DialogClose
        data-slot="perfume-dialog-close"
        :aria-label="t('shop.perfume.dialog.close')"
        class="bg-shop-soft text-shop-ink hover:bg-shop-line focus-visible:ring-shop-ring grid size-8 shrink-0 cursor-pointer place-items-center rounded-2xl outline-none focus-visible:ring-2"
      >
        <IconX aria-hidden="true" class="size-4" />
      </DialogClose>
    </template>
    <template #reviews>
        <PerfumeReviews :slug="detail.slug" :rating="detail.rating" heading-tag="h3" >
          <template #footer><ReviewViewerState :perfume-id="detail.id" :slug="detail.slug" /></template>
        </PerfumeReviews>
      </template>
  </PerfumeDetailView>
  <div v-else class="flex flex-col gap-3">
    <DialogTitle class="sr-only">{{ t("shop.perfume.dialog.label") }}</DialogTitle>
    <div v-if="query.isError.value && !notFound" data-slot="perfume-error" class="bg-shop-surface rounded-shop-panel flex min-h-52 flex-col items-center justify-center gap-4 p-6 text-sm">
      <p role="status">{{ t("shop.perfume.error") }}</p>
      <ShopButton data-slot="perfume-retry" @click="query.refetch()">{{ t("shop.perfume.retry") }}</ShopButton>
      <DialogClose class="text-shop-muted focus-visible:ring-shop-ring rounded-md text-sm underline outline-none focus-visible:ring-2">{{ t("shop.perfume.dialog.close") }}</DialogClose>
    </div>
    <PerfumeDetailSkeleton v-else />
  </div>
</template>
