// The six brand accent presets a client picks from in Settings.
// Shared by the API (validation) and mirrored by the mobile app's
// `src/constants/brandColors.ts` — keep the two lists in sync.
export const BRAND_ACCENTS = {
  green: { primary: '#00CC6A', primaryDark: '#16a34a', primaryLight: '#EFF6FF' },
  blue: { primary: '#2563EB', primaryDark: '#1D4ED8', primaryLight: '#EFF6FF' },
  purple: { primary: '#7C3AED', primaryDark: '#6D28D9', primaryLight: '#F5F3FF' },
  orange: { primary: '#EA580C', primaryDark: '#C2410C', primaryLight: '#FFF7ED' },
  red: { primary: '#DC2626', primaryDark: '#B91C1C', primaryLight: '#FEF2F2' },
  teal: { primary: '#0D9488', primaryDark: '#0F766E', primaryLight: '#F0FDFA' },
} as const;

export type BrandAccent = keyof typeof BRAND_ACCENTS;

export const BRAND_ACCENT_KEYS = Object.keys(BRAND_ACCENTS) as BrandAccent[];

export function isBrandAccent(value: unknown): value is BrandAccent {
  return typeof value === 'string' && (BRAND_ACCENT_KEYS as string[]).includes(value);
}
