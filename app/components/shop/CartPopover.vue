<script setup lang="ts">
/**
 * Desktop cart popover shell (storefront-shell spec, "Cart popover shell"). It owns the trigger,
 * panel, loading placeholder and empty state; it builds no cart logic.
 *
 * A popover (dialog semantics), not a menu: its content is a cart, not menu items.
 *
 * Contract for the cart effort:
 * - prop `count`: number. When omitted it is the browser cart's total bottles (cart store); the
 *   cart is empty until the client has hydrated, so server HTML never shows a badge. No badge at 0;
 *   the badge reads "99+" above 99. A polite live region announces "Cart: N bottles".
 * - prop `status`: `'loading' | 'ready'` (default `'ready'`). `loading` shows a skeleton.
 * - default slot: the filled-cart content.
 * - No slot content, or `count` 0, with `status='ready'` shows the empty state.
 * - Open state is `useCartPopover()` (`isOpen`, `open`, `close`, `toggle`).
 */
import { IconShoppingBag } from "@tabler/icons-vue";
import IconButton from "~/components/design-system/IconButton.vue";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { useCartStore } from "~/stores/cart";

const props = withDefaults(defineProps<{ count?: number; status?: "loading" | "ready" }>(), {
  count: undefined,
  status: undefined,
});
const { t } = useI18n();
const cart = useCartStore();
const { total, badge, badgeText, announcement } = useCartBadge(() => props.count);
// Until the browser cart has loaded the shell shows its skeleton, unless the host decides.
const shownStatus = computed(() => props.status ?? (props.count !== undefined || cart.hydrated ? "ready" : "loading"));
const slots = useSlots();
const route = useRoute();
const { isOpen, close } = useCartPopover();

const hasContent = computed(() => total.value > 0 && !!slots.default);

// Any navigation closes the popover (including re-visiting the cart page).
watch(() => route.fullPath, close);
</script>

<template>
  <!-- Announces changes of the count; absent from the server HTML because the cart is still empty there. -->
  <span data-slot="cart-live" role="status" aria-live="polite" class="sr-only">{{ announcement }}</span>
  <Popover v-model:open="isOpen">
    <PopoverTrigger as-child>
      <IconButton :label="badge ? `${t('nav.cart')}, ${badgeText}` : t('nav.cart')" class="border-[3px] transition-all hover:border-foreground" :class="isOpen && 'z-20'">
        <IconShoppingBag aria-hidden="true" :size="20" />
        <span
          v-if="badge"
          data-slot="cart-badge"
          class="bg-shop-inverse text-shop-inverse-ink rounded-shop-pill absolute -top-1 -end-1 grid min-w-5 place-items-center px-1 text-[11px] font-medium"
        >
          {{ badgeText }}
        </span>
      </IconButton>
    </PopoverTrigger>
    <PopoverContent
      align="end"
      :side-offset="12"
      data-slot="cart-popover-panel"
      :aria-label="t('cart.title')"
      class="bg-shop-popover text-shop-ink border-shop-line rounded-shop-panel shadow-shop-lg z-50 w-[420px] max-w-[calc(100vw-2rem)] p-6"
    >
      <h2 class="mb-4 text-base font-semibold">{{ t("cart.title") }}</h2>
      <div v-if="shownStatus === 'loading'" data-slot="cart-loading" class="space-y-3" aria-busy="true">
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
