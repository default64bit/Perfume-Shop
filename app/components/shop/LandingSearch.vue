<script setup lang="ts">
import { IconLoader2, IconSearch } from "@tabler/icons-vue";
import { keepPreviousData, useQuery } from "@tanstack/vue-query";
import { onClickOutside, refDebounced, useMediaQuery } from "@vueuse/core";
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

// Below `lg` the search takes the screen while it is in use: the page blurs behind it, the field moves
// to the top and the suggestions fill the room the on-screen keyboard leaves below it. Only the field's
// classes change (it is never moved in the DOM), so it keeps focus and the keyboard stays up.
const compact = useMediaQuery("(max-width: 1023.98px)");
const expanded = ref(false);
const viewport = useVisualViewport();
const panelStyle = computed(() =>
  expanded.value
    ? { top: `${viewport.offsetTop.value}px`, height: `${viewport.height.value}px` }
    : undefined,
);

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
  if (field.value && document.activeElement === field.value) expand();
});
watch(queryText, () => (active.value = -1));
watch(
  () => route.fullPath,
  () => {
    open.value = false;
    expanded.value = false;
  },
);
watch(compact, (isCompact) => {
  if (!isCompact) expanded.value = false;
});
// A tap on the blurred page (outside the field and its suggestions) closes the search.
onClickOutside(root, () => {
  if (expanded.value) collapse();
  else open.value = false;
});

function expand() {
  if (compact.value) expanded.value = true;
}
function collapse() {
  open.value = false;
  expanded.value = false;
  field.value?.blur();
}
function go(href: string) {
  collapse();
  return navigateTo(href);
}
function onInput() {
  open.value = true;
}
function onFocus() {
  onInput();
  expand();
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
      } else if (expanded.value) {
        event.preventDefault();
        collapse();
      } else if (text.value) {
        event.preventDefault();
        text.value = "";
      }
      break;
  }
}
</script>

<template>
  <div v-hydrated class="text-shop-ink mx-auto w-full max-w-2xl text-start">
    <ScrollLock :locked="expanded" />
    <div
      v-if="expanded"
      data-slot="search-backdrop"
      aria-hidden="true"
      class="bg-shop-bg/60 fixed inset-0 z-50 backdrop-blur-md"
    />
    <!-- Holds the field's place in the page while the expanded field sits at the top of the screen. -->
    <div class="h-14">
      <div
        ref="root"
        data-slot="search-panel"
        :data-expanded="expanded ? 'true' : undefined"
        :class="
          expanded
            ? 'pointer-events-none fixed inset-x-0 z-50 mx-auto flex w-full max-w-4xl flex-col gap-3 p-4'
            : 'relative'
        "
        :style="panelStyle"
      >
        <div class="pointer-events-auto flex items-center gap-2">
          <form
            role="search"
            method="get"
            :action="routes.shop()"
            :aria-label="t('landing.search.label')"
            class="min-w-0 flex-1"
            @submit.prevent="go(routes.shopSearch(typed))"
          >
            <div
              class="border-shop-ink bg-shop-surface rounded-shop-pill flex h-14 items-center gap-3 border-2 ps-5 pe-1.5 transition-all focus-within:ring-2"
              :class="
                expanded
                  ? 'focus-within:ring-shop-ring ring-offset-shop-bg'
                  : 'focus-within:ring-shop-inverse-ink focus-within:ring-offset-2 focus-within:ring-offset-shop-inverse'
              "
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
                @focus="onFocus"
                @keydown="onKeydown"
              />
              <button
                type="submit"
                class="bg-shop-inverse text-shop-inverse-ink rounded-shop-pill focus-visible:ring-shop-ring h-10 shrink-0 px-5 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-shop-surface"
              >
                {{ t("landing.search.submit") }}
              </button>
            </div>
          </form>
          <button
            v-if="expanded"
            type="button"
            data-slot="search-close"
            class="text-shop-ink focus-visible:ring-shop-ring rounded-shop-pill h-10 shrink-0 px-2 text-sm font-medium outline-none focus-visible:ring-2"
            @click="collapse"
          >
            {{ t("landing.search.close") }}
          </button>
        </div>

        <p class="sr-only" role="status" aria-live="polite">{{ announcement }}</p>

        <div
          v-if="visible"
          class="bg-shop-surface text-shop-ink border-shop-line rounded-shop-card shadow-shop-md overflow-hidden border"
          :class="
            expanded
              ? 'pointer-events-auto flex min-h-0 flex-col'
              : 'absolute inset-x-0 top-full z-20 mt-4'
          "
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
            class="overflow-y-auto overscroll-contain py-1"
            :class="expanded ? 'min-h-0' : 'max-h-96'"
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
    </div>
  </div>
</template>
