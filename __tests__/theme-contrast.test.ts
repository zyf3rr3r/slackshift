import { THEME_LIST, type ThemeId, type ThemePalette } from '../src/theme';

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

describe('All four material themes pass WCAG AA contrast checks', () => {
  test.each(THEME_LIST.map((t): [ThemeId, ThemePalette] => [t.id, t]))(
    'theme %s meets >= 4.5:1 for primary ink, muted text, and CTA text',
    (_id: ThemeId, palette: ThemePalette) => {
      expect(contrastRatio(palette.ink, palette.bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(palette.ink, palette.paper)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(palette.muted, palette.bg)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(palette.muted, palette.paper)).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(palette.onAccent, palette.accent)).toBeGreaterThanOrEqual(4.5);
    },
  );
});
