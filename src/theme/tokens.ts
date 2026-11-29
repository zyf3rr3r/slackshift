export const SPACING = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 24,
  xxl: 32,
} as const;

export const RADII = {
  sm: 8,
  md: 12,
  lg: 18,
  xl: 22,
  pill: 999,
} as const;

export const TOUCH_TARGET_MIN = 48;

export const TYPE = {
  heroTitle: { fontSize: 48, lineHeight: 50, fontWeight: '800' as const, letterSpacing: -2.2 },
  wordmark: { fontSize: 21, lineHeight: 24, fontWeight: '800' as const, letterSpacing: -1.0 },
  modalTitle: { fontSize: 26, lineHeight: 30, fontWeight: '800' as const, letterSpacing: -0.9 },
  scoreBig: { fontSize: 42, lineHeight: 44, fontWeight: '800' as const, letterSpacing: -1.8 },
  resultBig: { fontSize: 56, lineHeight: 60, fontWeight: '800' as const, letterSpacing: -2.4 },
  hudValue: { fontSize: 19, lineHeight: 22, fontWeight: '700' as const },
  hudLabel: { fontSize: 10, lineHeight: 13, fontWeight: '700' as const, letterSpacing: 1.1 },
  eyebrow: { fontSize: 10, lineHeight: 13, fontWeight: '700' as const, letterSpacing: 1.6 },
  body: { fontSize: 14, lineHeight: 20, fontWeight: '400' as const },
  buttonPrimary: { fontSize: 18, lineHeight: 22, fontWeight: '700' as const },
  button: { fontSize: 14, lineHeight: 18, fontWeight: '600' as const },
  caption: { fontSize: 12, lineHeight: 16, fontWeight: '500' as const },
} as const;
