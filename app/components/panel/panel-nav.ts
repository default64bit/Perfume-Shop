import {
  IconClipboardCheck,
  IconFiles,
  IconLayoutDashboard,
  IconSettings,
  IconUsers,
} from "@tabler/icons-vue";
import type { Component } from "vue";

export const panelNavIcons: Record<string, Component> = {
  "/panel": IconLayoutDashboard,
  "/panel/applications": IconFiles,
  "/panel/review": IconClipboardCheck,
  "/panel/people": IconUsers,
  "/panel/settings": IconSettings,
};

export type PanelCrumb = {
  label: string;
  to?: string;
};
