import { MD3DarkTheme, MD3LightTheme } from "react-native-paper";

import { AppPalette, radii, typography } from "@/theme/tokens";

/** Adapts the app tokens to React Native Paper's Material 3 theme contract. */
export function createFrappeTheme(palette: AppPalette, isDark: boolean) {
  const baseTheme = isDark ? MD3DarkTheme : MD3LightTheme;
  return {
    ...baseTheme,
    roundness: radii.md / 4,
    colors: {
      ...baseTheme.colors,
      backdrop: palette.scrim,
      elevation: {
        level0: "transparent", level1: palette.surface,
        level2: palette.surfaceContainer, level3: palette.surfaceContainer,
        level4: palette.surfaceContainerHigh, level5: palette.surfaceContainerHigh,
      },
      inverseOnSurface: palette.surface,
      inversePrimary: palette.primary,
      inverseSurface: palette.onSurface,
      onPrimaryContainer: palette.onPrimary,
      onSecondary: palette.onPrimary,
      onSecondaryContainer: palette.onSurface,
      onTertiary: palette.onPrimary,
      onTertiaryContainer: palette.onSurface,
      secondaryContainer: palette.surfaceContainerHigh,
      surfaceDisabled: isDark ? "rgba(248, 248, 248, 0.12)" : "rgba(23, 23, 23, 0.12)",
      onSurfaceDisabled: palette.disabled,
      tertiary: palette.primary,
      tertiaryContainer: palette.surfaceContainerHigh,
      background: palette.background,
      error: palette.error,
      errorContainer: palette.errorSurface,
      onBackground: palette.onSurface,
      onError: palette.onPrimary,
      onErrorContainer: palette.onError,
      onPrimary: palette.onPrimary,
      onSurface: palette.onSurface,
      onSurfaceVariant: palette.onSurfaceMuted,
      outline: palette.border,
      outlineVariant: palette.borderSubtle,
      primary: palette.primary,
      primaryContainer: palette.primary,
      secondary: palette.success,
      surface: palette.surface,
      surfaceVariant: palette.surfaceContainer,
    },
    fonts: {
      ...baseTheme.fonts,
      bodyLarge: {
        ...baseTheme.fonts.bodyLarge,
        fontFamily: typography.fontFamily.regular,
      },
      bodyMedium: {
        ...baseTheme.fonts.bodyMedium,
        fontFamily: typography.fontFamily.regular,
      },
      bodySmall: {
        ...baseTheme.fonts.bodySmall,
        fontFamily: typography.fontFamily.regular,
      },
      labelLarge: {
        ...baseTheme.fonts.labelLarge,
        fontFamily: typography.fontFamily.medium,
      },
      titleMedium: {
        ...baseTheme.fonts.titleMedium,
        fontFamily: typography.fontFamily.semibold,
      },
    },
  };
}
