import {
  languageSwitchHref,
  type SwitchableLocale,
} from "~~/shared/utils/locale-switch";

const CODES: readonly SwitchableLocale[] = ["fa", "en"];

/** Per-page override for locale-switch targets (e.g. a single-locale Blog Article falling back to `/en/blog` or `/blog`). */
export function useLocaleSwitchOverride() {
  return useState<Partial<Record<SwitchableLocale, string>> | null>("locale-switch-override", () => null);
}

/** Options for the language switch: every target is a real, crawlable URL. */
export function useLocaleSwitch() {
  const { locale } = useI18n();
  const route = useRoute();
  const switchLocalePath = useSwitchLocalePath();
  const override = useLocaleSwitchOverride();

  const options = computed(() => {
    const search = /\?[^#]*/.exec(route.fullPath)?.[0] ?? "";
    return CODES.map((code) => {
      const forced = override.value?.[code];
      return {
        code,
        current: locale.value === code,
        href: forced
          ? forced
          : languageSwitchHref({
              target: code,
              switchPath: switchLocalePath(code),
              search,
              hash: route.hash,
            }),
      };
    });
  });

  const current = computed(
    () => options.value.find((option) => option.current) ?? options.value[0]!,
  );
  const other = computed(
    () => options.value.find((option) => !option.current) ?? options.value[1]!,
  );

  return { options, current, other };
}
