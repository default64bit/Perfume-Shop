<script setup lang="ts">
import { useReviewDraft } from "~/composables/useMyReview";
import { useReviewComposerStore } from "~/stores/review-composer";
import { useSignInDialogStore } from "~/stores/sign-in-dialog";

// What the Reviews card offers below the list, by viewer (shop-page spec "Viewer states under the
// review list"): a guest gets "Sign in to write a review"; a signed-in shopper without a pending or
// verified review (a rejected or hidden one counts as none) gets the "Write a review" pill; a pending
// review shows the Waiting line and a verified one a muted "You have reviewed this perfume." The state
// comes from one private call made after the session read; nothing personal is in the cached HTML, so
// the server renders nothing here. After a guest signs in with a review intent for this perfume the
// composer opens empty and focused, unless an active review exists.
const props = defineProps<{ perfumeId: string; slug: string }>();

const { t } = useI18n();
// The router's current route, not `useRoute()`: behind the product dialog `useRoute()` is still the shop.
const currentRoute = useRouter().currentRoute;
const signIn = useSignInDialogStore();
const composerStore = useReviewComposerStore();
const perfumeId = toRef(props, "perfumeId");
const my = useMyReview(perfumeId, toRef(props, "slug"));
const { draft, discard } = useReviewDraft(perfumeId);

const open = ref(false);
const pill = ref<HTMLElement | null>(null);
const waiting = ref<HTMLElement | null>(null);
const reviewed = ref<HTMLElement | null>(null);
const mounted = ref(false);
onMounted(() => (mounted.value = true));

function signInToWrite() {
  signIn.open({ intent: { kind: "review", payload: { perfumeId: props.perfumeId, slug: props.slug }, returnPath: currentRoute.value.fullPath } });
}

// The guest intent resumes into an empty, focused composer once the account's state is known.
watch(
  () => [my.status.value, my.isSignedIn.value] as const,
  ([status, signedIn]) => {
    if (!signedIn || status === undefined) return;
    if (!composerStore.take(props.perfumeId)) return;
    if (status !== "none") return;
    // An empty composer, whatever an earlier account left in memory.
    discard();
    open.value = true;
  },
  { immediate: true },
);

async function onSubmit() {
  const result = await my.submit({ ranking: draft.value.ranking!, body: draft.value.body });
  if (result === "failed") return;
  discard();
  open.value = false;
}
// Focus returns to the control that opened the composer, or to what replaced it.
function restoreFocus() {
  void nextTick(() => (pill.value ?? waiting.value ?? reviewed.value)?.focus());
}
</script>

<template>
  <div data-slot="review-viewer" class="border-shop-line border-t pt-4">
    <template v-if="mounted">
      <button
        v-if="my.isGuest.value"
        type="button"
        data-slot="review-sign-in"
        class="bg-shop-soft text-shop-ink hover:bg-shop-line focus-visible:ring-shop-ring rounded-shop-pill h-10.25 w-full cursor-pointer px-5 text-sm font-medium outline-none focus-visible:ring-2"
        @click="signInToWrite"
      >
        {{ t("shop.perfume.reviews.signIn") }}
      </button>
      <template v-else-if="my.isSignedIn.value && my.status.value !== undefined">
        <p v-if="my.status.value === 'pending'" ref="waiting" tabindex="-1" data-slot="review-waiting" class="text-shop-muted bg-shop-soft rounded-shop-card p-3 text-sm outline-none">
          {{ t("shop.perfume.reviews.waiting") }}
        </p>
        <p v-else-if="my.status.value === 'verified'" ref="reviewed" tabindex="-1" data-slot="review-reviewed" class="text-shop-muted text-sm outline-none">
          {{ t("shop.perfume.reviews.reviewed") }}
        </p>
        <button
          v-else
          ref="pill"
          type="button"
          data-slot="review-write"
          class="border-shop-line text-shop-ink hover:bg-shop-soft focus-visible:ring-shop-ring rounded-shop-pill h-10.25 cursor-pointer border px-5 text-sm font-medium outline-none focus-visible:ring-2"
          @click="open = true"
        >
          {{ t("shop.perfume.reviews.write") }}
        </button>
      </template>
    </template>

    <ReviewComposer
      v-if="mounted && my.isSignedIn.value"
      v-model:open="open"
      v-model:ranking="draft.ranking"
      v-model:body="draft.body"
      :sending="my.isSending.value"
      @submit="onSubmit"
      @closed="restoreFocus"
    />
  </div>
</template>
