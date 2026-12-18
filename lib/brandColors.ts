// The six brand accent presets a client picks from in Settings.
// Chosen to be clearly distinguishable at a glance: no near-identical pairs
// (orange/red and blue/purple are gone). Kept: green, red, blue.
// Added: khaki, slate, pink.
// Shared by the API (validation) and mirrored by the mobile app's
// `src/constants/brandColors.ts` — keep the two lists in sync.
export const BRAND_ACCENTS = {
  green: { primary: '#00CC6A', primaryDark: '#16a34a', primaryLight: '#EFF6FF' },
  red: { primary: '#DC2626', primaryDark: '#B91C1C', primaryLight: '#FEF2F2' },
  blue: { primary: '#2563EB', primaryDark: '#1D4ED8', primaryLight: '#EFF6FF' },
  khaki: { primary: '#B5A642', primaryDark: '#8F8434', primaryLight: '#F6F3E2' },
  slate: { primary: '#475569', primaryDark: '#334155', primaryLight: '#F1F5F9' },
  pink: { primary: '#DB2777', primaryDark: '#BE185D', primaryLight: '#FDF2F8' },
} as const;

export type BrandAccent = keyof typeof BRAND_ACCENTS;

export const BRAND_ACCENT_KEYS = Object.keys(BRAND_ACCENTS) as BrandAccent[];

export function isBrandAccent(value: unknown): value is BrandAccent {
  return typeof value === 'string' && (BRAND_ACCENT_KEYS as string[]).includes(value);
}
