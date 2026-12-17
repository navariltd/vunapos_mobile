import { DarkTheme, DefaultTheme, type Theme } from "expo-router";

import { createFrappeTheme } from "@/theme/frappeTheme";
import type { AppPalette } from "@/theme/tokens";

/**
 * React Navigation's theme for the restaurant tabs. Without it every tab scene
 * is painted with the library's light default (#f2f2f2), even in dark mode.
 */
export function restaurantNavigationTheme(palette: AppPalette, isDark: boolean): Theme {
  const base = isDark ? DarkTheme : DefaultTheme;
  return {
    ...base,
    dark: isDark,
    colors: {
      ...base.colors,
      background: palette.background,
      border: palette.border,
      card: palette.surface,
      notification: palette.notification,
      primary: palette.primary,
      text: palette.onSurface,
    },
  };
}

/** Compatibility export; Paper has one application-wide token mapping. */
export const restaurantPaperTheme = createFrappeTheme;
