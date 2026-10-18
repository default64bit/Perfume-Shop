import { surfaceForPath, type Surface } from "~~/shared/utils/surface";

/**
 * Document-level attributes derived from the URL alone: `lang`, `dir` and `data-surface`.
 * Nothing here reads a cookie, so cached HTML is identical for every visitor.
 */
export function useRootAttributes(forceSurface?: Surface) {
  const { localeProperties } = useI18n();
  const route = useRoute();

  const surface = computed<Surface>(
    () => forceSurface ?? surfaceForPath(route.path),
  );
  const direction = computed(() =>
    localeProperties.value.dir === "rtl" ? "rtl" : "ltr",
  );

  useHead({
    htmlAttrs: {
      lang: computed(() => localeProperties.value.language ?? "fa-IR"),
      dir: direction,
      "data-surface": surface,
    },
  });

  return { surface, direction };
}
