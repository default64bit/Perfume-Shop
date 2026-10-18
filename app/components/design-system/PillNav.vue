<script setup lang="ts">
export interface PillNavItem {
  key: string;
  label: string;
  to: string;
  active: boolean;
}

defineProps<{ items: PillNavItem[]; label: string }>();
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
  </nav>
</template>
