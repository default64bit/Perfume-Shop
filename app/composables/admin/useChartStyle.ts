import type { DrawnChartStyle } from "./useChartTheme";
import { useAdminDashboardPreferences } from "./useAdminDashboard";

/**
 * The signed-in admin's Chart style, read from the one preferences query every chart shares (so a change in the picker
 * redraws every chart at once). Soft until the preferences arrive, and for a style that is not drawn yet.
 */
export function useChartStyle() {
  const preferences = useAdminDashboardPreferences();
  return computed<DrawnChartStyle>(() => (preferences.data.value?.chartStyle === "glow" ? "glow" : "soft"));
}
