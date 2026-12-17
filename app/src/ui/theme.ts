/** The Shwaya brand colors. Screens use the roles in `colors`, not these. */
const brand = {
  sand: '#F2C27B',
  clay: '#C9714B',
  night: '#1A1714',
  cream: '#F5EFE6',
} as const;

/** Brand colors by role. The in-between shades are warm so they sit with night and cream. */
export const colors = {
  bg: brand.night,
  surface: '#221E1A',
  border: '#2E2A25',
  borderStrong: '#3A342D',
  text: brand.cream,
  textMuted: '#C8BFB3',
  textFaint: '#A0968A',
  textArabicSoft: '#DDD5CA',
  accent: brand.sand,
  onAccent: brand.night,
  onAccentMuted: '#5A4630',
  successBg: '#33291B',
  successText: '#F8DDB4',
  errorBg: '#2E1C15',
  errorText: brand.clay,
} as const;

export const fonts = {
  regular: 'Manrope_400Regular',
  medium: 'Manrope_500Medium',
  semibold: 'Manrope_600SemiBold',
  arabic: 'NotoKufiArabic_700Bold',
  arabicMedium: 'NotoKufiArabic_500Medium',
} as const;

export const radii = { card: 28, button: 20, field: 16 } as const;
