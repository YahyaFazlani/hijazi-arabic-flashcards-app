/** Tokens lifted from the Kilma design canvas. */
export const colors = {
  bg: '#14161A',
  surface: '#1C1F24',
  border: '#2A2E34',
  borderStrong: '#3A3F46',
  text: '#E9ECEF',
  textMuted: '#9AA3AD',
  textFaint: '#8A929B',
  textArabicSoft: '#C9CED4',
  accent: '#7FD1AE',
  onAccent: '#0E1A14',
  onAccentMuted: '#1F3B2E',
  successBg: '#1E2E27',
  successText: '#BFEBD6',
  errorBg: '#2E1E20',
  errorText: '#F0B8BE',
} as const;

export const fonts = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  arabic: 'NotoNaskhArabic_700Bold',
  arabicMedium: 'NotoNaskhArabic_500Medium',
} as const;

export const radii = { card: 28, button: 20, field: 16, tile: 10 } as const;
