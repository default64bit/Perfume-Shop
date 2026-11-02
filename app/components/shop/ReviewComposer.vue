<script setup lang="ts">
import { IconStar, IconX } from "@tabler/icons-vue";
import { useMediaQuery } from "@vueuse/core";
import { RadioGroupItem, RadioGroupRoot } from "reka-ui";
import { REVIEW_MAX_LENGTH } from "~~/shared/schemas/review-write";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "~/components/ui/dialog";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "~/components/ui/sheet";

// The review composer (shop-page spec "Review form and submission"): a centered 480 px dialog over
// the product dialog from `lg`, a bottom drawer on phones. The ranking is five stars with none chosen,
// a radio group (arrow keys move and choose, "3 of 5 stars"); the text accepts at most 1,000
// characters with a live "n / 1000" counter. Nothing is sent without both; the first invalid control
// is focused. The draft is kept by the host in memory per perfume until sent.
defineProps<{ sending: boolean }>();
const ranking = defineModel<number | null>("ranking", { required: true });
const body = defineModel<string>("body", { required: true });
const open = defineModel<boolean>("open", { required: true });
const emit = defineEmits<{ submit: []; closed: [] }>();

const { t, locale } = useI18n();
const lang = computed(() => (locale.value === "en" ? "en" : "fa"));
const isDesktop = useMediaQuery("(min-width: 1024px)");
const digits = (n: number) => toLocaleDigits(String(n), lang.value);

const rankingError = ref(false);
const textError = ref(false);
const stars = ref<HTMLElement | null>(null);
const textarea = ref<HTMLTextAreaElement | null>(null);

watch(open, (isOpen) => {
  if (isOpen) {
    rankingError.value = false;
    textError.value = false;
  }
});
watch(ranking, () => (rankingError.value &&= ranking.value === null));
watch(body, () => (textError.value &&= body.value.trim() === ""));

function onSubmit() {
  rankingError.value = ranking.value === null;
  textError.value = body.value.trim() === "";
  if (rankingError.value) return void nextTick(() => stars.value?.querySelector<HTMLElement>("[role='radio']")?.focus());
  if (textError.value) return void nextTick(() => textarea.value?.focus());
  emit("submit");
}
// Focus lands on the first control when it opens (the stars), as a composer for typing.
function onOpenAutoFocus(event: Event) {
  event.preventDefault();
  void nextTick(() => stars.value?.querySelector<HTMLElement>("[role='radio']")?.focus());
}
// The host puts focus back on the control that opened it.
const onCloseAutoFocus = (event: Event) => {
  event.preventDefault();
  emit("closed");
};
const bodyChange = (event: Event) => (body.value = (event.target as HTMLTextAreaElement).value.slice(0, REVIEW_MAX_LENGTH));
</script>

<template>
  <component :is="isDesktop ? Dialog : Sheet" v-model:open="open">
    <component
      :is="isDesktop ? DialogContent : SheetContent"
      v-bind="isDesktop ? {} : { side: 'bottom' }"
      :show-close-button="false"
      data-slot="review-composer"
      class="bg-shop-surface text-shop-ink border-shop-line gap-0 p-0 lg:max-w-120 lg:rounded-shop-panel max-lg:rounded-t-shop-panel max-lg:max-h-[90dvh] lg:w-120 lg:ring-0"
      @open-auto-focus="onOpenAutoFocus"
      @close-auto-focus="onCloseAutoFocus"
    >
      <div class="flex shrink-0 items-center justify-between px-5 pt-5 pb-3">
        <component :is="isDesktop ? DialogTitle : SheetTitle" class="text-shop-ink text-lg font-semibold">{{ t("shop.perfume.reviews.composer.title") }}</component>
        <button
          type="button"
          data-slot="review-close"
          :aria-label="t('shop.perfume.reviews.composer.close')"
          class="hover:bg-shop-soft focus-visible:ring-shop-ring grid size-9 place-items-center rounded-full outline-none focus-visible:ring-2"
          @click="open = false"
        >
          <IconX aria-hidden="true" class="size-5" />
        </button>
      </div>
      <component :is="isDesktop ? DialogDescription : SheetDescription" class="sr-only">{{ t("shop.perfume.reviews.composer.help") }}</component>

      <form class="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 pb-5" novalidate @submit.prevent="onSubmit">
        <div class="flex flex-col gap-2">
          <p id="review-ranking-label" class="text-shop-ink text-sm font-medium">{{ t("shop.perfume.reviews.composer.ranking") }}</p>
          <div ref="stars">
            <RadioGroupRoot
              v-model="ranking"
              data-slot="review-ranking"
              aria-labelledby="review-ranking-label"
              :aria-describedby="rankingError ? 'review-ranking-error' : undefined"
              :aria-invalid="rankingError ? 'true' : undefined"
              :dir="lang === 'en' ? 'ltr' : 'rtl'"
              orientation="horizontal"
              class="flex gap-1"
            >
              <RadioGroupItem
                v-for="n in 5"
                :key="n"
                :value="n"
                :aria-label="t('shop.perfume.reviews.composer.star', { n: digits(n) })"
                data-slot="review-star"
                class="focus-visible:ring-shop-ring text-shop-ink grid size-10 cursor-pointer place-items-center rounded-full outline-none focus-visible:ring-2"
              >
                <IconStar aria-hidden="true" class="size-7" :class="ranking !== null && n <= ranking ? 'fill-current' : ''" :stroke-width="1.5" />
              </RadioGroupItem>
            </RadioGroupRoot>
          </div>
          <p v-if="rankingError" id="review-ranking-error" data-slot="review-ranking-error" role="alert" class="text-shop-destructive text-sm">{{ t("shop.perfume.reviews.composer.rankingError") }}</p>
        </div>

        <div class="flex flex-col gap-2">
          <label for="review-text" class="text-shop-ink text-sm font-medium">{{ t("shop.perfume.reviews.composer.text") }}</label>
          <textarea
            id="review-text"
            ref="textarea"
            :value="body"
            data-slot="review-text"
            rows="5"
            :maxlength="REVIEW_MAX_LENGTH"
            :aria-invalid="textError ? 'true' : undefined"
            :aria-describedby="textError ? 'review-text-error review-count' : 'review-count'"
            class="border-shop-line bg-shop-surface text-shop-ink placeholder:text-shop-muted focus-visible:border-shop-ring focus-visible:ring-shop-ring/30 aria-invalid:border-shop-destructive aria-invalid:ring-shop-destructive/20 rounded-shop-card w-full resize-none border px-4 py-3 text-sm outline-none transition-[color,box-shadow] focus-visible:ring-2 aria-invalid:ring-2"
            :placeholder="t('shop.perfume.reviews.composer.placeholder')"
            @input="bodyChange"
          />
          <div class="flex items-start justify-between gap-3">
            <p v-if="textError" id="review-text-error" data-slot="review-text-error" role="alert" class="text-shop-destructive text-sm">{{ t("shop.perfume.reviews.composer.textError") }}</p>
            <span v-else />
            <p id="review-count" data-slot="review-count" class="text-shop-muted text-xs" dir="ltr">{{ digits(body.length) }} / {{ digits(REVIEW_MAX_LENGTH) }}</p>
          </div>
        </div>

        <ShopButton type="submit" data-slot="review-submit" :loading="sending" class="w-full">{{ t("shop.perfume.reviews.composer.submit") }}</ShopButton>
      </form>
    </component>
  </component>
</template>
