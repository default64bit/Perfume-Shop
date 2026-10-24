<script setup lang="ts">
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import AdminRankingStars from "~/components/admin/AdminRankingStars.vue";
import type { AdminReviewItem } from "~~/shared/schemas/admin-reviews";
import { reviewActionsFor, type ReviewAction } from "~~/shared/utils/review-actions";
import { formatDateTime } from "~~/shared/utils/format-date";
import { formatPhoneForDisplay } from "~~/shared/utils/locale-digits";
import { localizedPath } from "~~/shared/utils/locale-path";

// The full review in a Sheet from the inline-end side (left in fa, right in en; full width below `sm`).
// The page owns the open state through the `review` URL parameter and passes the item once it has it.
const props = defineProps<{
  open: boolean;
  /** The review to show; null while it loads or when it does not exist. */
  review: AdminReviewItem | null;
  loading: boolean;
  /** The deep-linked id has no review (404). */
  missing: boolean;
  failed: boolean;
  /** A request for this review is in flight. */
  busy: boolean;
}>();
const emit = defineEmits<{ close: []; retry: []; action: [action: ReviewAction]; "close-auto-focus": [event: Event] }>();
// The footer is absent when no action applies (rejected, hidden, or the admin's own review).
const actions = computed(() => (props.review ? reviewActionsFor(props.review) : []));

const { t, locale } = useI18n();
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const dash = computed(() => t("admin.reviews.sheet.none"));
const nameOf = (names: { fa: string | null; en: string | null }) => (locale.value === "en" ? (names.en ?? names.fa) : (names.fa ?? names.en)) ?? t("admin.reviews.perfume.untitled");
const authorName = (review: AdminReviewItem) => [review.author.givenName, review.author.familyName].filter(Boolean).join(" ") || t("admin.reviews.author.noName");
const perfumeHref = (review: AdminReviewItem) => localizedPath(`/admin/products/${review.perfume.id}`, digits.value);
const at = (iso: string | null) => (iso ? formatDateTime(iso, digits.value) : dash.value);
const description = computed(() =>
  props.review ? t("admin.reviews.sheet.description", { perfume: nameOf(props.review.perfume.name), author: authorName(props.review) }) : t("admin.reviews.sheet.title"),
);
</script>

<template>
  <Sheet :open="open" @update:open="(value: boolean) => !value && emit('close')">
    <SheetContent class="overflow-y-auto data-[side=end]:w-full data-[side=end]:sm:max-w-md" data-slot="review-sheet" @close-auto-focus="(event: Event) => emit('close-auto-focus', event)">
      <SheetHeader>
        <SheetTitle>{{ t("admin.reviews.sheet.title") }}</SheetTitle>
        <SheetDescription>{{ description }}</SheetDescription>
      </SheetHeader>

      <div v-if="loading" class="grid gap-3 px-4" aria-busy="true">
        <Skeleton class="h-6 w-2/3" />
        <Skeleton class="h-24 w-full" />
        <Skeleton class="h-6 w-1/2" />
      </div>
      <p v-else-if="missing" class="px-4 text-sm font-medium" role="status" data-slot="review-missing">{{ t("admin.reviews.sheet.missing") }}</p>
      <div v-else-if="failed" role="alert" class="mx-4 flex flex-col items-start gap-3 rounded-lg border p-4">
        <p class="text-sm font-medium">{{ t("admin.reviews.sheet.loadError") }}</p>
        <Button type="button" variant="outline" size="sm" @click="emit('retry')">{{ t("admin.shell.retry") }}</Button>
      </div>
      <dl v-else-if="review" class="grid gap-4 px-4 pb-4 text-sm" data-slot="review-details">
        <div class="grid gap-1">
          <dt class="text-muted-foreground text-xs">{{ t("admin.reviews.sheet.perfume") }}</dt>
          <dd class="flex flex-wrap items-center gap-2">
            <NuxtLink :to="perfumeHref(review)" class="font-medium hover:underline">{{ nameOf(review.perfume.name) }}</NuxtLink>
            <Badge v-if="review.perfume.status !== 'published'" variant="outline">{{ t(`admin.reviews.perfume.${review.perfume.status}`) }}</Badge>
          </dd>
        </div>
        <div class="grid gap-1">
          <dt class="text-muted-foreground text-xs">{{ t("admin.reviews.sheet.author") }}</dt>
          <dd class="flex flex-wrap items-center gap-2">
            <span class="font-medium">{{ authorName(review) }}</span>
            <span dir="ltr">{{ formatPhoneForDisplay(review.author.phoneE164, digits) }}</span>
            <Badge v-if="review.author.disabled" variant="secondary">{{ t("admin.reviews.author.disabled") }}</Badge>
            <Badge v-if="review.buyer" variant="default">{{ t("admin.reviews.buyer") }}</Badge>
          </dd>
        </div>
        <div class="grid gap-1">
          <dt class="text-muted-foreground text-xs">{{ t("admin.reviews.sheet.ranking") }}</dt>
          <dd><AdminRankingStars :ranking="review.ranking" /></dd>
        </div>
        <div class="grid gap-1">
          <dt class="text-muted-foreground text-xs">{{ t("admin.reviews.sheet.text") }}</dt>
          <dd class="whitespace-pre-wrap break-words" data-slot="review-body">{{ review.body }}</dd>
        </div>
        <div class="grid gap-1">
          <dt class="text-muted-foreground text-xs">{{ t("admin.reviews.sheet.submitted") }}</dt>
          <dd>{{ at(review.createdAt) }}</dd>
        </div>
        <template v-if="review.status !== 'pending'">
          <div v-if="review.verifiedAt" class="grid gap-1">
            <dt class="text-muted-foreground text-xs">{{ t("admin.reviews.sheet.verifiedAt") }}</dt>
            <dd>{{ at(review.verifiedAt) }}</dd>
          </div>
          <div class="grid gap-1">
            <dt class="text-muted-foreground text-xs">{{ t("admin.reviews.sheet.moderatedAt") }}</dt>
            <dd>{{ at(review.moderatedAt) }}</dd>
          </div>
          <div class="grid gap-1">
            <dt class="text-muted-foreground text-xs">{{ t("admin.reviews.sheet.moderator") }}</dt>
            <dd>{{ review.moderator ? (review.moderator.name ?? t("admin.reviews.author.noName")) : dash }}</dd>
          </div>
          <div v-if="review.moderationReason" class="grid gap-1">
            <dt class="text-muted-foreground text-xs">{{ t("admin.reviews.sheet.reason") }}</dt>
            <dd class="whitespace-pre-wrap break-words">{{ review.moderationReason }}</dd>
          </div>
        </template>
      </dl>

      <SheetFooter v-if="review && actions.length" data-slot="review-actions-footer" class="sm:flex-row">
        <Button v-for="action in actions" :key="action" type="button" :variant="action === 'verify' ? 'default' : 'destructive'" :loading="busy" @click="emit('action', action)">
          {{ t(`admin.reviews.actions.${action}`) }}
        </Button>
      </SheetFooter>
    </SheetContent>
  </Sheet>
</template>
