import {
  readScreenPreferences,
  type ScreenAppearance,
  type ScreenLanguage,
  type ScreenPreferences,
} from "~~/shared/utils/screen-preferences";

export function useScreenPreferences() {
  const stored = useCookie<ScreenPreferences | null>("screen-preferences");
  const screen = useState<ScreenPreferences>("screen-preferences", () =>
    readScreenPreferences(stored.value),
  );

  function remember(next: ScreenPreferences) {
    screen.value = next;
    stored.value = next;
  }

  function rememberLanguage(language: ScreenLanguage) {
    remember({ ...screen.value, language });
  }

  function rememberAppearance(appearance: ScreenAppearance) {
    remember({ ...screen.value, appearance });
  }

  return { screen, rememberLanguage, rememberAppearance };
}
