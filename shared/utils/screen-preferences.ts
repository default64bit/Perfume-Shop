export type ScreenLanguage = "fa" | "en";
export type ScreenAppearance = "light" | "dark";

export type ScreenPreferences = {
  language: ScreenLanguage;
  appearance: ScreenAppearance;
};

const freshBrowser: ScreenPreferences = { language: "fa", appearance: "light" };

function isLanguage(value: unknown): value is ScreenLanguage {
  return value === "fa" || value === "en";
}

function isAppearance(value: unknown): value is ScreenAppearance {
  return value === "light" || value === "dark";
}

function recordFrom(stored: unknown): Record<string, unknown> | null {
  const value = typeof stored === "string" ? parsed(stored) : stored;
  if (!value || typeof value !== "object") return null;
  return value as Record<string, unknown>;
}

function parsed(stored: string): unknown {
  try {
    return JSON.parse(stored);
  } catch {
    return null;
  }
}

/** Nothing stored is a fresh browser: Farsi and light. */
export function readScreenPreferences(stored: unknown): ScreenPreferences {
  const record = recordFrom(stored);
  if (!record) return freshBrowser;
  return {
    language: isLanguage(record.language)
      ? record.language
      : freshBrowser.language,
    appearance: isAppearance(record.appearance)
      ? record.appearance
      : freshBrowser.appearance,
  };
}
