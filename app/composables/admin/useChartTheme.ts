/** The colours of a chart style for the current theme (ADR-0031): read from the named `--chart-<style>-*` variables. */
export interface ChartTokens {
  bar: string;
  barNegative: string;
  hatch: string;
  grid: string;
  text: string;
  focus: string;
}

const read = (style: CSSStyleDeclaration, name: string) => style.getPropertyValue(name).trim();

export function readChartTokens(style: "soft" = "soft"): ChartTokens {
  const computed = getComputedStyle(document.documentElement);
  const token = (name: string) => read(computed, `--chart-${style}-${name}`);
  return { bar: token("bar"), barNegative: token("bar-negative"), hatch: token("hatch"), grid: token("grid"), text: token("text"), focus: token("focus") };
}

/**
 * The chart tokens as a ref that is re-read whenever the theme changes (the `dark` class on `<html>` flips), so a
 * chart built from it redraws in the new colours. Datasets must depend on this ref, not cache their colours.
 */
export function useChartTheme(style: "soft" = "soft") {
  const tokens = ref<ChartTokens>(readChartTokens(style));
  onMounted(() => {
    tokens.value = readChartTokens(style);
    const observer = new MutationObserver(() => (tokens.value = readChartTokens(style)));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "data-surface"] });
    onBeforeUnmount(() => observer.disconnect());
  });
  return tokens;
}
