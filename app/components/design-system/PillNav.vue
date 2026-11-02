<script setup lang="ts">
export interface PillNavItem {
  key: string;
  label: string;
  to: string;
  active: boolean;
  /** False for a link whose page may answer an expected 404 (About before its first save): no payload prefetch. */
  prefetch?: boolean;
}

// `pending` appends a skeleton pill that reserves the space of an item still being decided.
defineProps<{ items: PillNavItem[]; label: string; pending?: boolean }>();
</script>

<template>
  <nav
    :aria-label="label"
    class="bg-shop-surface border-shop-line rounded-shop-pill flex items-center gap-1 border p-1"
  >
    <template v-for="item in items" :key="item.key">
      <slot :name="`item-${item.key}`" :item="item">
        <NuxtLink
          :to="item.to"
          :prefetch="item.prefetch ?? true"
          :aria-current="item.active ? 'page' : undefined"
          class="focus-visible:ring-shop-ring ring-offset-shop-bg rounded-shop-pill inline-flex h-9.25 items-center px-4 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
          :class="
            item.active
              ? 'bg-shop-inverse text-shop-inverse-ink'
              : 'text-shop-muted hover:bg-shop-soft hover:text-shop-ink'
          "
        >
          {{ item.label }}
        </NuxtLink>
      </slot>
    </template>
    <span
      v-if="pending"
      aria-hidden="true"
      data-slot="pill-nav-skeleton"
      class="bg-shop-soft rounded-shop-pill block h-9.25 w-16 motion-safe:animate-pulse"
    />
  </nav>
</template>
