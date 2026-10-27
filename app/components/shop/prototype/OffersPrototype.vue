<script setup lang="ts">
import OffersVariantBillboard from "./OffersVariantBillboard.vue";
import OffersVariantEditorial from "./OffersVariantEditorial.vue";
import OffersVariantQuiet from "./OffersVariantQuiet.vue";
import PrototypeSwitcher from "./PrototypeSwitcher.vue";

// Three variants of the Offers section and the promoted price, switchable via ?variant=,
// on the landing page between the hero and search.
// A Billboard pair — paired campaign banners under a thin title ticker.
// B Editorial type — oversized scrolling titles and a portrait card rail.
// C Quiet spread — one flipping title and a single typographic offer.
const route = useRoute();
const router = useRouter();

const variants = [
  { key: "a", name: "Billboard pair", component: OffersVariantBillboard },
  { key: "b", name: "Editorial type", component: OffersVariantEditorial },
  { key: "c", name: "Quiet spread", component: OffersVariantQuiet },
] as const;

type Key = (typeof variants)[number]["key"];

const currentKey = computed<Key>(() => {
  const raw = route.query.variant;
  const value = Array.isArray(raw) ? raw[0] : raw;
  return variants.some((item) => item.key === value) ? (value as Key) : "a";
});
const current = computed(() => variants.find((item) => item.key === currentKey.value) ?? variants[0]);
const stateLine = ref("marquee playing");

function select(key: Key) {
  const query = { ...route.query };
  if (key === "a") delete query.variant;
  else query.variant = key;
  void router.replace({ query });
}

function cycle(step: number) {
  const index = variants.findIndex((item) => item.key === currentKey.value);
  const next = variants[(index + step + variants.length) % variants.length]!;
  select(next.key);
}
</script>

<template>
  <component :is="current.component" :key="current.key" @state="stateLine = $event" />
  <PrototypeSwitcher :label="`${current.key.toUpperCase()} · ${current.name}`" :state-line="stateLine" @prev="cycle(-1)" @next="cycle(1)" />
</template>
