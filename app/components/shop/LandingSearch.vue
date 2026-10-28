<script setup lang="ts">
import { IconLoader2, IconSearch } from "@tabler/icons-vue";
import { keepPreviousData, useQuery } from "@tanstack/vue-query";
import { onClickOutside, refDebounced } from "@vueuse/core";
import {
  SUGGESTION_LIMITS,
  type SearchSuggestions,
} from "~~/shared/schemas/search-suggestions";
import { toLocaleDigits } from "~~/shared/utils/locale-digits";
import ShopFromPrice from "~/components/shop/ShopFromPrice.vue";

// Landing search (landing + catalog-browsing specs): an inline ARIA combobox with live suggestions
// and an always-present last "See all results" option. It is a real GET form to the catalog, so it
// still works before hydration. Suggestions never count as Popular search appearances.
const { t, locale } = useI18n();
const routes = useShopRoutes();
const route = useRoute();
// A fixed id (there is one landing search): generated ids would differ between the server render and
// a lazily hydrated client, leaving aria-controls pointing at nothing.
const uid = "landing-search";
const digits = computed(() => (locale.value === "en" ? "en" : "fa"));
const nameOf = (name: { fa: string; en: string }) =>
  locale.value === "en" ? name.en || name.fa : name.fa || name.en;

const root = ref<HTMLElement | null>(null);
const field = ref<HTMLInputElement | null>(null);
const text = ref("");
const open = ref(false);
const active = ref(-1);

const debounced = refDebounced(text, 250);
const queryText = computed(() => debounced.value.trim());
const typed = computed(() => text.value.trim());
const enabled = computed(
  () => queryText.value.length >= SUGGESTION_LIMITS.minQueryLength,
);

const query = useQuery({
  queryKey: computed(() => ["search-suggestions", queryText.value] as const),
  queryFn: () =>
    $fetch<SearchSuggestions>("/api/v1/catalog/search-suggestions", {
      query: { q: queryText.value },
      headers: { accept: "application/json" },
    }),
  enabled,
  placeholderData: keepPreviousData,
  staleTime: 30_000,
  retry: false,
  refetchOnWindowFocus: false,
});

const visible = computed(
  () => open.value && typed.value.length >= SUGGESTION_LIMITS.minQueryLength,
);
const data = computed(() => query.data.value);
const isLoading = computed(() => query.isFetching.value);
const hasError = computed(
  () => query.isError.value && !query.isFetching.value && !data.value,
);
const isEmpty = computed(
  () =>
    !!data.value &&
    !query.isFetching.value &&
    data.value.perfumes.length +
      data.value.brands.length +
      data.value.notes.length ===
      0,
);

type Row = {
  id: string;
  kind: "perfume" | "brand" | "note" | "all";
  href: string;
};
const rows = computed<Row[]>(() => {
  const d = data.value;
  const list: Row[] = [];
  d?.perfumes.forEach((p) =>
    list.push({
      id: `p-${p.id}`,
      kind: "perfume",
      href: routes.perfume(p.slug),
    }),
  );
  d?.brands.forEach((b) =>
    list.push({ id: `b-${b.id}`, kind: "brand", href: routes.shopBrand(b.id) }),
  );
  d?.notes.forEach((n) =>
    list.push({ id: `n-${n.id}`, kind: "note", href: routes.shopNote(n.id) }),
  );
  list.push({ id: "all", kind: "all", href: routes.shopSearch(typed.value) });
  return list;
});
const optionId = (index: number) => `${uid}-opt-${index}`;
const indexOf = (id: string) => rows.value.findIndex((row) => row.id === id);

const suggestionCount = computed(() => rows.value.length - 1);
const announcement = computed(() =>
  visible.value && data.value && !isLoading.value
    ? t("landing.search.resultCount", {
        count: toLocaleDigits(String(suggestionCount.value), digits.value),
      })
    : "",
);

// Text typed before this component hydrated lives only in the DOM; adopt it instead of wiping it.
onMounted(() => {
  if (field.value?.value) {
    text.value = field.value.value;
    open.value = true;
  }
});
watch(queryText, () => (active.value = -1));
watch(
  () => route.fullPath,
  () => (open.value = false),
);
onClickOutside(root, () => (open.value = false));

function go(href: string) {
  open.value = false;
  return navigateTo(href);
}
function onInput() {
  open.value = true;
}
function onKeydown(event: KeyboardEvent) {
  const total = rows.value.length;
  switch (event.key) {
    case "ArrowDown":
      if (
        !visible.value &&
        typed.value.length >= SUGGESTION_LIMITS.minQueryLength
      )
        open.value = true;
      if (!visible.value && !open.value) return;
      event.preventDefault();
      active.value = (active.value + 1) % total;
      break;
    case "ArrowUp":
      if (!visible.value) return;
      event.preventDefault();
      active.value = active.value <= 0 ? total - 1 : active.value - 1;
      break;
    case "Enter":
      if (!typed.value) return;
      event.preventDefault();
      go(
        visible.value && active.value >= 0
          ? rows.value[active.value]!.href
          : routes.shopSearch(typed.value),
      );
      break;
    case "Escape":
      if (visible.value) {
        event.preventDefault();
        open.value = false;
        active.value = -1;
      } else if (text.value) {
        event.preventDefault();
        text.value = "";
      }
      break;
  }
}
</script>

<template>
  <div ref="root" v-hydrated class="relative mx-auto w-full max-w-4xl px-4 py-6 md:px-10">
    <form
      role="search"
      method="get"
      :action="routes.shop()"
      :aria-label="t('landing.search.label')"
      @submit.prevent="go(routes.shopSearch(typed))"
    >
      <div
        class="border-shop-ink bg-shop-surface focus-within:ring-shop-ring rounded-shop-pill flex h-14 items-center gap-3 border-2 ps-5 pe-1.5 focus-within:ring-2 transition-all ring-offset-shop-bg"
      >
        <IconSearch
          aria-hidden="true"
          class="text-shop-muted size-5 shrink-0"
        />
        <input
          ref="field"
          v-model="text"
          type="search"
          name="q"
          role="combobox"
          autocomplete="off"
          enterkeyhint="search"
          :placeholder="t('landing.search.placeholder')"
          :aria-label="t('landing.search.label')"
          aria-autocomplete="list"
          aria-haspopup="listbox"
          :aria-expanded="visible ? 'true' : 'false'"
          :aria-controls="`${uid}-listbox`"
          :aria-activedescendant="
            visible && active >= 0 ? optionId(active) : undefined
          "
          class="placeholder:text-shop-muted h-full min-w-0 flex-1 bg-transparent text-sm outline-none"
          @input="onInput"
          @focus="onInput"
          @keydown="onKeydown"
        />
        <button
          type="submit"
          class="bg-shop-inverse text-shop-inverse-ink rounded-shop-pill h-10 shrink-0 px-5 text-sm font-medium"
        >
          {{ t("landing.search.submit") }}
        </button>
      </div>
    </form>

    <p class="sr-only" role="status" aria-live="polite">{{ announcement }}</p>

    <div
      v-if="visible"
      class="bg-shop-surface border-shop-line rounded-shop-card shadow-shop-md absolute inset-x-4 top-full z-20 -mt-2 overflow-hidden border md:inset-x-10"
    >
      <p
        v-if="isLoading"
        data-slot="search-loading"
        role="status"
        class="text-shop-muted flex items-center gap-2 px-4 py-3 text-sm"
      >
        <IconLoader2
          aria-hidden="true"
          class="size-4 animate-spin motion-reduce:animate-none"
        />
        {{ t("landing.search.loading") }}
      </p>
      <div
        v-if="hasError"
        data-slot="search-error"
        class="flex items-center justify-between gap-3 px-4 py-3 text-sm"
      >
        <span>{{ t("landing.search.error") }}</span>
        <button
          data-slot="search-retry"
          type="button"
          class="underline"
          @click="query.refetch()"
        >
          {{ t("landing.search.retry") }}
        </button>
      </div>
      <p
        v-if="isEmpty"
        data-slot="search-empty"
        class="text-shop-muted px-4 py-3 text-sm"
      >
        {{ t("landing.search.noMatches", { query: typed }) }}
      </p>

      <ul
        :id="`${uid}-listbox`"
        role="listbox"
        :aria-label="t('landing.search.label')"
        class="max-h-96 overflow-y-auto py-1"
      >
        <template v-if="data">
          <li v-for="p in data.perfumes" :key="p.id" role="presentation">
            <NuxtLink
              :id="optionId(indexOf(`p-${p.id}`))"
              :to="routes.perfume(p.slug)"
              role="option"
              tabindex="-1"
              :aria-selected="active === indexOf(`p-${p.id}`) ? 'true' : 'false'"
              class="flex items-center gap-3 px-4 py-2"
              :class="active === indexOf(`p-${p.id}`) ? 'bg-shop-soft' : ''"
            >
              <NuxtImg
                :src="p.image.url"
                :alt="''"
                :width="40"
                :height="40"
                loading="lazy"
                class="rounded-shop-card size-10 shrink-0 object-cover"
                :class="p.unavailable ? 'opacity-60' : ''"
              />
              <span class="flex min-w-0 flex-col">
                <span class="truncate text-sm font-medium">{{ nameOf(p.name) }}</span>
                <span class="text-shop-muted truncate text-xs">
                  <template v-if="p.brand">{{ nameOf(p.brand) }} · </template>
                  <template v-if="p.unavailable">{{ t("landing.search.unavailable") }}</template>
                  <ShopFromPrice v-else :unit-toman="p.fromPriceToman" :list-toman="p.listFromPriceToman" :percentage="p.promotionPercentage" />
                </span>
              </span>
            </NuxtLink>
          </li>
          <li v-for="b in data.brands" :key="`b-${b.id}`" role="presentation">
            <NuxtLink
              :id="optionId(indexOf(`b-${b.id}`))"
              :to="routes.shopBrand(b.id)"
              role="option"
              tabindex="-1"
              :aria-selected="active === indexOf(`b-${b.id}`) ? 'true' : 'false'"
              class="flex items-center gap-2 px-4 py-2 text-sm"
              :class="active === indexOf(`b-${b.id}`) ? 'bg-shop-soft' : ''"
            >
              <span class="text-shop-muted text-xs">{{ t("landing.search.brands") }}</span>
              <span class="font-medium">{{ nameOf(b.name) }}</span>
            </NuxtLink>
          </li>
          <li v-for="n in data.notes" :key="`n-${n.id}`" role="presentation">
            <NuxtLink
              :id="optionId(indexOf(`n-${n.id}`))"
              :to="routes.shopNote(n.id)"
              role="option"
              tabindex="-1"
              :aria-selected="active === indexOf(`n-${n.id}`) ? 'true' : 'false'"
              class="flex items-center gap-2 px-4 py-2 text-sm"
              :class="active === indexOf(`n-${n.id}`) ? 'bg-shop-soft' : ''"
            >
              <span class="text-shop-muted text-xs">{{ t("landing.search.notes") }}</span>
              <span class="font-medium">{{ nameOf(n.name) }}</span>
            </NuxtLink>
          </li>
        </template>
        <li role="presentation" class="border-shop-line border-t">
          <NuxtLink
            :id="optionId(rows.length - 1)"
            :to="routes.shopSearch(typed)"
            role="option"
            tabindex="-1"
            :aria-selected="active === rows.length - 1 ? 'true' : 'false'"
            class="flex items-center gap-2 px-4 py-3 text-sm font-medium"
            :class="active === rows.length - 1 ? 'bg-shop-soft' : ''"
          >
            <IconSearch aria-hidden="true" class="size-4" />
            {{ t("landing.search.seeAll", { query: typed }) }}
          </NuxtLink>
        </li>
      </ul>
    </div>
  </div>
</template>
