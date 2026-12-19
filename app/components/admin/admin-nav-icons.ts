import {
  IconArticle, IconPerfume, IconBuildingStore, IconChartBar, IconCalendarEvent, IconDiscount2, IconFileImport, IconFileText, IconFlower, IconHistory, IconLayoutDashboard,
  IconMessageStar, IconPackage, IconReceiptRefund, IconRulerMeasure, IconScale, IconSettings, IconShieldLock, IconUsers, IconWallet,
} from "@tabler/icons-vue";
import type { Component } from "vue";

/** The tint hue (HSL degrees) of each section's empty-state card and page-title icon tile. */
export const ADMIN_NAV_HUES: Record<string, number> = {
  dashboard: 200,
  reports: 215,
  products: 238,
  brands: 25,
  "scent-notes": 150,
  occasions: 330,
  "bottle-sizes": 180,
  import: 100,
  orders: 45,
  "cancellation-requests": 5,
  "payment-reconciliation": 60,
  wallets: 120,
  discounts: 300,
  reviews: 75,
  "shop-content": 170,
  blog: 195,
  users: 260,
  roles: 285,
  "shop-settings": 220,
  "audit-log": 350,
};
export const DEFAULT_ADMIN_HUE = 238;
/**
 * The soft translucent background of a section's tint, in the hue `--admin-hue` (set inline from
 * ADMIN_NAV_HUES). An arbitrary-value class, so `cn` lets it replace a component's own `bg-*`.
 */
export const ADMIN_TINT_CLASS = "bg-[hsl(var(--admin-hue)_16%_42%/33%)]";

/** Tabler icon per nav item key (kept out of `shared/` so the config stays framework-free). */
export const ADMIN_NAV_ICONS: Record<string, Component> = {
  dashboard: IconLayoutDashboard,
  reports: IconChartBar,
  products: IconPerfume,
  brands: IconBuildingStore,
  "scent-notes": IconFlower,
  occasions: IconCalendarEvent,
  "bottle-sizes": IconRulerMeasure,
  import: IconFileImport,
  orders: IconPackage,
  "cancellation-requests": IconReceiptRefund,
  "payment-reconciliation": IconScale,
  wallets: IconWallet,
  discounts: IconDiscount2,
  reviews: IconMessageStar,
  "shop-content": IconFileText,
  blog: IconArticle,
  users: IconUsers,
  roles: IconShieldLock,
  "shop-settings": IconSettings,
  "audit-log": IconHistory,
};
