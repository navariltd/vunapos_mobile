/**
 * Application design tokens. They are deliberately semantic rather than tied
 * to a screen or framework, so the same hierarchy holds in light and dark
 * appearances. The visual direction is modern Material 3 with the quiet,
 * high-density practicality familiar from Frappe—not a literal Frappe port.
 */
/** Semantic colours used by both application appearances. */
export type AppPalette = {
  background: string;
  border: string;
  borderSubtle: string;
  disabled: string;
  error: string;
  errorSurface: string;
  onError: string;
  onNotification: string;
  navActive: string;
  navSelected: string;
  onPrimary: string;
  onSurface: string;
  onSurfaceMuted: string;
  notification: string;
  primary: string;
  scrim: string;
  success: string;
  surface: string;
  surfaceContainer: string;
  surfaceContainerHigh: string;
  warning: string;
  warningSurface: string;
};

export const lightPalette: AppPalette = {
  navActive: "#C54514", navSelected: "#FFF4ED",
  background: "#F6F7F8",
  border: "#E5E7EA",
  borderSubtle: "#ededed",
  disabled: "#a3a3a3",
  error: "#B91C1C",
  errorSurface: "#fff0f0",
  onError: "#941f1f",
  onNotification: "#ffffff",
  onPrimary: "#ffffff",
  onSurface: "#191B1D",
  onSurfaceMuted: "#656A70",
  primary: "#C54514",
  notification: "#d32f2f",
  scrim: "rgba(23, 23, 23, 0.48)",
  success: "#15803D",
  surface: "#ffffff",
  surfaceContainer: "#F6F7F8",
  surfaceContainerHigh: "#e9e9e9",
  warning: "#8a4b08",
  warningSurface: "#fff1e2",
};

export const darkPalette: AppPalette = {
  navActive: "#F58C54", navSelected: "#382820",
  background: "#181A1C",
  border: "#44484D",
  borderSubtle: "#2a2a2a",
  disabled: "#8a8a8a",
  error: "#FFA5A5",
  errorSurface: "#442126",
  onError: "#ffd9db",
  onNotification: "#ffffff",
  onPrimary: "#171717",
  onSurface: "#F6F7F8",
  onSurfaceMuted: "#B8BDC2",
  primary: "#F58C54",
  notification: "#d32f2f",
  scrim: "rgba(0, 0, 0, 0.64)",
  success: "#83D69D",
  surface: "#202225",
  surfaceContainer: "#292C30",
  surfaceContainerHigh: "#2a2a2a",
  warning: "#ffb77d",
  warningSurface: "#4b2a0d",
};

// Compatibility alias: every workspace uses the application palette.
export const sellingPalettes = {
  light: lightPalette,
  dark: darkPalette,
} satisfies Record<"light" | "dark", AppPalette>;

export const spacing = {
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
  xxxl: 40,
} as const;

export const radii = {
  sm: 4,
  md: 8,
  lg: 12,
  pill: 999,
} as const;

export const typography = {
  fontFamily: {
    medium: "Inter_500Medium",
    regular: "Inter_400Regular",
    semibold: "Inter_600SemiBold",
  },
  lineHeight: {
    body: 21,
    compact: 18,
    heading: 30,
  },
  size: {
    body: 14,
    heading: 26,
    small: 13,
    tiny: 11,
  },
} as const;

export const shiftActionColors = {
  light: { background: "#F58C54", foreground: "#191B1D", focus: "#C54514" },
  dark: { background: "#C54514", foreground: "#FFFFFF", focus: "#F58C54" },
} as const;
