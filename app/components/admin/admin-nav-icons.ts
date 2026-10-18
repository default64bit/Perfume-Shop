import {
  IconBottle, IconBuildingStore, IconCategory, IconDiscount2, IconFileText, IconHistory, IconLayoutDashboard,
  IconMessageStar, IconPackage, IconReceiptRefund, IconScale, IconSettings, IconShieldLock, IconSparkles, IconTags, IconUsers, IconWallet,
} from "@tabler/icons-vue";
import type { Component } from "vue";

/** Tabler icon per nav item key (kept out of `shared/` so the config stays framework-free). */
export const ADMIN_NAV_ICONS: Record<string, Component> = {
  dashboard: IconLayoutDashboard,
  products: IconBottle,
  brands: IconBuildingStore,
  "scent-notes": IconSparkles,
  occasions: IconTags,
  "bottle-sizes": IconCategory,
  orders: IconPackage,
  "cancellation-requests": IconReceiptRefund,
  "payment-reconciliation": IconScale,
  wallets: IconWallet,
  discounts: IconDiscount2,
  reviews: IconMessageStar,
  "shop-content": IconFileText,
  users: IconUsers,
  roles: IconShieldLock,
  "shop-settings": IconSettings,
  "audit-log": IconHistory,
};
