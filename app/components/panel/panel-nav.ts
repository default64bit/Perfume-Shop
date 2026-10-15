import {
  IconCategory,
  IconLayoutDashboard,
  IconPackage,
  IconSettings,
  IconShoppingCart,
  IconUsers,
} from "@tabler/icons-vue";
import type { Component } from "vue";

export const panelNavIcons: Record<string, Component> = {
  "/panel": IconLayoutDashboard,
  "/panel/products": IconPackage,
  "/panel/categories": IconCategory,
  "/panel/orders": IconShoppingCart,
  "/panel/customers": IconUsers,
  "/panel/settings": IconSettings,
};

export type PanelCrumb = {
  label: string;
  to?: string;
};
