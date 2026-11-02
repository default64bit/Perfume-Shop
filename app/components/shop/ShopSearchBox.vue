<script setup lang="ts">
import { IconSearch, IconX } from "@tabler/icons-vue";

// The shop's search box (Figma `Search field` 61:2, shop frames): a plain search form, not the
// landing's suggestion combobox. It shows the URL's current search text and reports a submit as the
// trimmed text (an empty text means "remove the search"); the page turns that into a navigation that
// keeps the active filters. It is a real GET form to the shop, so it also works before hydration.
const props = defineProps<{ q?: string }>();
const emit = defineEmits<{ search: [text: string] }>();

const { t } = useI18n();
const routes = useShopRoutes();
const field = ref<HTMLInputElement | null>(null);
const text = ref(props.q ?? "");

// Back and forward change the URL's `q` without this box being touched.
watch(
  () => props.q,
  (value) => (text.value = value ?? ""),
);
// Text typed before this component hydrated lives only in the DOM; adopt it instead of wiping it.
onMounted(() => {
  if (field.value?.value && field.value.value !== text.value) text.value = field.value.value;
});

function submit() {
  emit("search", text.value.trim());
}
function clear() {
  text.value = "";
  emit("search", "");
  field.value?.focus();
}
</script>

<template>
  <form role="search" method="get" :action="routes.shop()" :aria-label="t('shop.catalog.search.label')" @submit.prevent="submit">
    <div
      class="border-shop-line bg-shop-surface focus-within:ring-shop-ring ring-offset-shop-bg rounded-shop-pill flex h-14 items-center gap-3 border ps-5 pe-1.5 focus-within:ring-2 focus-within:ring-offset-2"
    >
      <IconSearch aria-hidden="true" class="text-shop-muted size-5 shrink-0" />
      <input
        ref="field"
        v-model="text"
        type="search"
        name="q"
        autocomplete="off"
        enterkeyhint="search"
        :placeholder="t('shop.catalog.search.placeholder')"
        :aria-label="t('shop.catalog.search.label')"
        class="placeholder:text-shop-muted h-full min-w-0 flex-1 bg-transparent text-[15px] outline-none [&::-webkit-search-cancel-button]:hidden"
      >
      <button
        v-if="text"
        data-slot="shop-search-clear"
        type="button"
        :aria-label="t('shop.catalog.search.clear')"
        class="text-shop-muted hover:text-shop-ink focus-visible:ring-shop-ring rounded-shop-pill grid size-9 shrink-0 place-items-center outline-none focus-visible:ring-2"
        @click="clear"
      >
        <IconX aria-hidden="true" class="size-4" />
      </button>
      <button
        type="submit"
        class="bg-shop-inverse text-shop-inverse-ink rounded-shop-pill focus-visible:ring-shop-ring h-10 shrink-0 px-5 text-sm font-medium outline-none focus-visible:ring-2"
      >
        {{ t("shop.catalog.search.submit") }}
      </button>
    </div>
  </form>
</template>
