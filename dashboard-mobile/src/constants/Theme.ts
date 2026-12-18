// Theme colors shared by every screen.
// primary/primaryDark/primaryLight are the brand accent trio: they are
// replaced at runtime by the client's chosen brand color (see BrandContext).
// The object stays mutable on purpose — screens rebuild their stylesheets
// (useMemo keyed on the BrandContext version) after an accent swap.
export const Theme = {
  primary: '#00CC6A',
  primaryDark: '#16a34a',
  primaryLight: '#EFF6FF',
  background: '#ffffff',
  foreground: '#11181c',
  muted: '#f9fafb',
  mutedForeground: '#687076',
  border: '#e1e4e8',
  destructive: '#cf222e',
  destructiveForeground: '#ffffff',
  success: '#16a34a',
  successLight: '#dcfce7',
  warning: '#f59e0b',
  warningLight: '#fef3c7',
  error: '#dc2626',
  errorLight: '#fef2f2',
  gray50: '#f9fafb',
  gray100: '#f0f1f2',
  gray200: '#e1e4e8',
  gray300: '#d7dbdf',
  gray400: '#c9d1d9',
  gray500: '#687076',
  gray600: '#596068',
  gray700: '#37414a',
  gray800: '#25292e',
  gray900: '#11181c',
  // Design tokens
  radius: 6,
  // Shadows intentionally disabled for cards across the app.
  shadowSm: {} as Record<string, string | number>,
} as const;

export type BrandAccentColors = {
  primary: string;
  primaryDark: string;
  primaryLight: string;
};

// Swaps the accent trio in place. BrandContext bumps its `version` right after
// calling this so every mounted screen rebuilds its stylesheet against the new
// values (module-level StyleSheet.create would otherwise keep the old colors).
export function applyBrandAccent(colors: BrandAccentColors): void {
  const theme = Theme as unknown as Record<string, unknown>;
  theme.primary = colors.primary;
  theme.primaryDark = colors.primaryDark;
  theme.primaryLight = colors.primaryLight;
}
