<script setup lang="ts">
/**
 * Desktop cart popover shell (storefront-shell spec, "Cart popover shell"). It owns the trigger,
 * panel, loading placeholder and empty state; it builds no cart logic.
 *
 * Contract for the cart effort:
 * - prop `count`: number (default 0). No badge at 0; any cap such as "99+" is the cart's call.
 * - prop `status`: `'loading' | 'ready'` (default `'ready'`). `loading` shows a skeleton.
 * - default slot: the filled-cart content.
 * - No slot content, or `count` 0, with `status='ready'` shows the empty state.
 * - Open state is `useCartPopover()` (`isOpen`, `open`, `close`, `toggle`).
 */
import { IconShoppingBag } from "@tabler/icons-vue";
import IconButton from "~/components/design-system/IconButton.vue";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";

const props = withDefaults(defineProps<{ count?: number; status?: "loading" | "ready" }>(), {
  count: 0,
  status: "ready",
});
const slots = useSlots();
const { t } = useI18n();
const route = useRoute();
const { isOpen, close } = useCartPopover();

const hasContent = computed(() => props.count > 0 && !!slots.default);

// Any navigation closes the popover (including re-visiting the cart page).
watch(() => route.fullPath, close);
</script>

<template>
  <Popover v-model:open="isOpen">
    <PopoverTrigger as-child>
      <IconButton :label="t('nav.cart')" class="border-[3px] transition-all hover:border-foreground">
        <IconShoppingBag aria-hidden="true" :size="20" />
        <span
          v-if="count > 0"
          data-slot="cart-badge"
          class="bg-shop-inverse text-shop-inverse-ink rounded-shop-pill absolute -top-1 -end-1 grid min-w-5 place-items-center px-1 text-[11px] font-medium"
        >
          {{ count }}
        </span>
      </IconButton>
    </PopoverTrigger>
    <Teleport to="body">
      <div
        v-if="isOpen"
        data-slot="cart-scrim"
        class="bg-shop-scrim fixed inset-0 z-30 backdrop-blur-[24px]"
        aria-hidden="true"
      />
    </Teleport>
    <PopoverContent
      align="end"
      :side-offset="12"
      data-slot="cart-popover-panel"
      :aria-label="t('cart.title')"
      class="bg-shop-popover text-shop-ink border-shop-line rounded-shop-panel shadow-shop-lg z-50 w-[420px] max-w-[calc(100vw-2rem)] p-6"
    >
      <h2 class="mb-4 text-base font-semibold">{{ t("cart.title") }}</h2>
      <div v-if="status === 'loading'" data-slot="cart-loading" class="space-y-3" aria-busy="true">
        <Skeleton class="h-16 w-full" />
        <Skeleton class="h-16 w-full" />
      </div>
      <slot v-else-if="hasContent" />
      <div v-else data-slot="cart-empty" class="flex flex-col items-center gap-3 py-8 text-center">
        <IconShoppingBag aria-hidden="true" :size="40" class="text-shop-muted" />
        <p class="font-medium">{{ t("cart.emptyTitle") }}</p>
        <p class="text-shop-muted text-sm">{{ t("cart.emptyBody") }}</p>
      </div>
    </PopoverContent>
  </Popover>
</template>
