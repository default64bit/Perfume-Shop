<script setup lang="ts">
// Storefront empty state (Figma `Empty state` 170:513): an icon, a title, one explanatory line and
// optional actions. Purely visual; the caller owns the copy and what the actions do.
// A `kind` (addresses, favorites, wallet, orders) draws the profile variant as Figma shows it: a 96 px muted
// disc with a 40 px outline glyph above a 320 px wide stack. Without a `kind` it is the generic
// layout that takes its own icon in the `icon` slot (the cart and the shop use it).
import { IconHeart, IconMapPin, IconPackage, IconWallet } from "@tabler/icons-vue";
import type { Component } from "vue";

const props = defineProps<{ kind?: "addresses" | "favorites" | "wallet" | "orders"; title: string; description?: string }>();

const KIND_ICONS: Record<NonNullable<typeof props.kind>, Component> = {
  addresses: IconMapPin,
  favorites: IconHeart,
  wallet: IconWallet,
  orders: IconPackage,
};
const kindIcon = computed(() => (props.kind ? KIND_ICONS[props.kind] : undefined));
</script>

<template>
  <div
    data-slot="empty-state"
    :data-kind="kind"
    :class="kind ? 'mx-auto flex w-80 max-w-full flex-col items-center gap-3 text-center' : 'flex flex-col items-center gap-3 px-4 py-16 text-center'"
  >
    <span v-if="kind" data-slot="empty-state-icon" aria-hidden="true" class="bg-shop-soft text-shop-ink mb-1 grid size-24 place-items-center rounded-full">
      <slot name="icon"><component :is="kindIcon" class="size-10" :stroke="1.5" /></slot>
    </span>
    <span v-else-if="$slots.icon" class="text-shop-muted" aria-hidden="true"><slot name="icon" /></span>
    <h2 :class="kind ? 'text-shop-ink text-base font-medium' : 'text-shop-ink text-lg font-semibold'">{{ title }}</h2>
    <p v-if="description" class="text-shop-muted text-sm" :class="kind ? undefined : 'max-w-sm'">{{ description }}</p>
    <div v-if="$slots.actions" data-slot="empty-state-actions" class="mt-2 flex flex-wrap justify-center gap-2">
      <slot name="actions" />
    </div>
  </div>
</template>
