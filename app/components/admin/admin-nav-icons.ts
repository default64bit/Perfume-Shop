import {
  IconPerfume, IconBuildingStore, IconCalendarEvent, IconDiscount2, IconFileText, IconFlower, IconHistory, IconLayoutDashboard,
  IconMessageStar, IconPackage, IconReceiptRefund, IconRulerMeasure, IconScale, IconSettings, IconShieldLock, IconUsers, IconWallet,
} from "@tabler/icons-vue";
import type { Component } from "vue";

/** Tabler icon per nav item key (kept out of `shared/` so the config stays framework-free). */
export const ADMIN_NAV_ICONS: Record<string, Component> = {
  dashboard: IconLayoutDashboard,
  products: IconPerfume,
  brands: IconBuildingStore,
  "scent-notes": IconFlower,
  occasions: IconCalendarEvent,
  "bottle-sizes": IconRulerMeasure,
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
