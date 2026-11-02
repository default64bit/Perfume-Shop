<script setup lang="ts">
// Landing FAQ section (landing spec): the saved entries as a single-open accordion with the first
// item open. It is the `#faq` anchor the shell's FAQ links target; following one moves focus to the
// heading. No entries (or a failed section, which the page passes as empty) renders nothing at all.
const props = defineProps<{ entries: { id: string; question: { fa: string; en: string }; answer: { fa: string; en: string } }[] }>();

const { t, locale } = useI18n();
const route = useRoute();
const pick = (text: { fa: string; en: string }) => (locale.value === "en" ? text.en || text.fa : text.fa || text.en);
const items = computed(() => props.entries.map((e) => ({ id: e.id, title: pick(e.question), body: pick(e.answer) })));

const heading = ref<HTMLElement | null>(null);
function focusHeadingForHash() {
  if (route.hash === "#faq") nextTick(() => heading.value?.focus({ preventScroll: true }));
}
onMounted(focusHeadingForHash);
watch(() => route.hash, focusHeadingForHash);
</script>

<template>
  <section v-if="entries.length > 0" id="faq" v-hydrated class="mx-auto max-w-4xl scroll-mt-21.75 px-6 py-16" aria-labelledby="landing-faq-title">
    <h2 id="landing-faq-title" ref="heading" tabindex="-1" class="text-center text-3xl font-semibold text-balance outline-none md:text-4xl">
      {{ t("landing.faq.title") }}
    </h2>
    <ShopAccordion class="mt-10" :items="items" :default-open="entries[0]?.id" />
  </section>
</template>
