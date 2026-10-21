<script setup lang="ts">
import { IconShoppingBag, IconX } from "@tabler/icons-vue";
import { Sheet, SheetClose, SheetContent, SheetDescription, SheetTitle, SheetTrigger } from "~/components/ui/sheet";

// The phone Cart tab (shop-page spec "Cart on phones until the cart page exists"): a bottom drawer
// with the same content as the header dropdown and the same counter treatment on the tab. Interim:
// when the cart page ships the tab navigates to /cart and this is removed. It is a modal dialog on the
// project's Reka dialog behaviour (focus trap, Esc, scroll lock, focus back to the tab).
defineProps<{ tabClass: (string | boolean)[] | string }>();
const { t } = useI18n();
const route = useRoute();
const open = ref(false);
const { total, badge, badgeText, announcement } = useCartBadge();
watch(() => route.fullPath, () => (open.value = false));
</script>

<template>
  <span data-slot="cart-live" role="status" aria-live="polite" class="sr-only">{{ announcement }}</span>
  <Sheet v-model:open="open">
    <SheetTrigger as-child>
      <button type="button" data-slot="cart-tab" :class="tabClass" aria-haspopup="dialog">
        <span class="relative">
          <IconShoppingBag aria-hidden="true" :size="22" />
          <span
            v-if="badge"
            data-slot="cart-badge"
            class="bg-shop-inverse text-shop-inverse-ink rounded-shop-pill absolute -top-1.5 -end-2.5 grid min-w-4.5 place-items-center px-1 text-[10px] leading-4.5 font-medium"
          >{{ badgeText }}</span>
        </span>
        <span>{{ t("nav.cart") }}</span>
      </button>
    </SheetTrigger>
    <SheetContent
      side="bottom"
      :show-close-button="false"
      data-slot="cart-drawer"
      class="bg-shop-surface text-shop-ink border-shop-line rounded-t-shop-panel max-h-[90dvh] gap-0 p-0"
    >
      <div aria-hidden="true" class="bg-shop-line mx-auto mt-2.5 h-1 w-10 shrink-0 rounded-full" />
      <header class="flex shrink-0 items-center justify-between px-4 pt-3 pb-2">
        <SheetTitle class="text-shop-ink text-lg font-semibold">{{ t("cart.title") }}</SheetTitle>
        <SheetClose as-child>
          <button type="button" data-slot="cart-drawer-close" :aria-label="t('shop.catalog.mobile.close')" class="hover:bg-shop-soft focus-visible:ring-shop-ring grid size-9 place-items-center rounded-full outline-none focus-visible:ring-2">
            <IconX aria-hidden="true" class="size-5" />
          </button>
        </SheetClose>
      </header>
      <SheetDescription class="sr-only">{{ t("cart.dropdown.help") }}</SheetDescription>
      <div class="min-h-0 flex-1 overflow-y-auto px-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
        <CartContent v-if="total > 0" />
        <div v-else data-slot="cart-empty" class="flex flex-col items-center gap-3 py-8 text-center">
          <IconShoppingBag aria-hidden="true" :size="40" class="text-shop-muted" />
          <p class="font-medium">{{ t("cart.emptyTitle") }}</p>
          <p class="text-shop-muted text-sm">{{ t("cart.emptyBody") }}</p>
        </div>
      </div>
    </SheetContent>
  </Sheet>
</template>
