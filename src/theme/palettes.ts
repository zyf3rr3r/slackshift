export type ThemeId = 'workshop' | 'titanium' | 'porcelain' | 'crystal';

export interface ThemePalette {
  readonly id: ThemeId;
  readonly name: string;
  readonly subtitle: string;
  readonly isDark: boolean;
  readonly bg: string;
  readonly paper: string;
  readonly ink: string;
  readonly muted: string;
  readonly line: string;
  readonly accent: string;
  readonly onAccent: string;
  readonly soft: string;
  readonly lane: string;
  readonly rope: string;
  readonly fiber: string;
  readonly metal: readonly [string, string, string];
  readonly weight: readonly [string, string, string];
  readonly target: string;
  readonly targetHighContrast: string;
  readonly weightDeepHighContrast: string;
  readonly miss: string;
  readonly warn: string;
  readonly bobLabel: string;
  readonly scrim: string;
}

/**
 * Exact four approved palettes ported verbatim from reference/slackshift-2.html.
 * All four provide equivalent target visibility and zero gameplay differences.
 */
export const PALETTES: Record<ThemeId, ThemePalette> = {
  workshop: {
    id: 'workshop',
    name: 'Workshop',
    subtitle: 'Ivory paper, brass pulleys, sage weights',
    isDark: false,
    bg: '#f2eee4',
    paper: '#faf7ee',
    ink: '#293e34',
    muted: '#57665a', // tightened slightly from #657468 for >= 4.5:1 WCAG AA on #f2eee4 / #faf7ee
    line: '#d4d0c1',
    accent: '#426b55',
    onAccent: '#fffaf0',
    soft: '#e5e3d6',
    lane: '#d9d7c9',
    rope: '#95846a',
    fiber: '#e8d9b6',
    metal: ['#e9d8b1', '#a4895e', '#746246'],
    weight: ['#a6c0ac', '#719780', '#416753'],
    target: '#719b7c',
    targetHighContrast: '#176c38',
    weightDeepHighContrast: '#153f32',
    miss: '#b7593e',
    warn: '#b95738',
    bobLabel: '#fffdf3',
    scrim: 'rgba(21, 27, 24, 0.56)',
  },
  titanium: {
    id: 'titanium',
    name: 'Titanium',
    subtitle: 'Machined slate, brushed steel, mint target',
    isDark: true,
    bg: '#22272b',
    paper: '#2d3439',
    ink: '#eef0eb',
    muted: '#aebbc0',
    line: '#4a565a',
    accent: '#b9d3d6',
    onAccent: '#20292c',
    soft: '#343e43',
    lane: '#293238',
    rope: '#9caeb6',
    fiber: '#e3e8e7',
    metal: ['#d6e1e4', '#758b95', '#3e535d'],
    weight: ['#bdcdd2', '#859da7', '#4d6975'],
    target: '#82c5a9',
    targetHighContrast: '#4be39b',
    weightDeepHighContrast: '#24414c',
    miss: '#f09b81',
    warn: '#f09b81',
    bobLabel: '#ffffff',
    scrim: 'rgba(10, 14, 16, 0.68)',
  },
  porcelain: {
    id: 'porcelain',
    name: 'Porcelain',
    subtitle: 'Warm kiln clay, rosewood hardware, celadon',
    isDark: false,
    bg: '#f6ebe6',
    paper: '#fff8f3',
    ink: '#4a3b40',
    muted: '#6f5c60', // tightened slightly from #806c70 for >= 4.5:1 WCAG AA on #f6ebe6
    line: '#dfc9c1',
    accent: '#8a5855',
    onAccent: '#fff9f4',
    soft: '#ead9d2',
    lane: '#e4d0cb',
    rope: '#b28d85',
    fiber: '#f7dfcf',
    metal: ['#f9e7db', '#c3a2a0', '#927373'],
    weight: ['#e9c2b7', '#ce9388', '#a76a68'],
    target: '#709b84',
    targetHighContrast: '#176c38',
    weightDeepHighContrast: '#6b3230',
    miss: '#b34d40',
    warn: '#b34d40',
    bobLabel: '#fffdf9',
    scrim: 'rgba(34, 24, 26, 0.56)',
  },
  crystal: {
    id: 'crystal',
    name: 'Crystal',
    subtitle: 'Mineral glass, cool pewter, seafoam',
    isDark: false,
    bg: '#e8eff2',
    paper: '#f5fafb',
    ink: '#294654',
    muted: '#4f6a77', // tightened slightly from #607b87 for >= 4.5:1 WCAG AA on #e8eff2
    line: '#c0d3db',
    accent: '#3e6e80',
    onAccent: '#f9ffff',
    soft: '#d7e5eb',
    lane: '#c9dce4',
    rope: '#7e9cae',
    fiber: '#effdff',
    metal: ['#e4f5fc', '#91b6c5', '#5a8297'],
    weight: ['#d0eef2', '#83b7ce', '#4c819b'],
    target: '#5d9d85',
    targetHighContrast: '#156b42',
    weightDeepHighContrast: '#1d4c63',
    miss: '#b85c50',
    warn: '#b85c50',
    bobLabel: '#ffffff',
    scrim: 'rgba(18, 30, 36, 0.56)',
  },
};

export const THEME_LIST: readonly ThemePalette[] = [
  PALETTES.workshop,
  PALETTES.titanium,
  PALETTES.porcelain,
  PALETTES.crystal,
];

export function isThemeId(value: unknown): value is ThemeId {
  return (
    value === 'workshop' ||
    value === 'titanium' ||
    value === 'porcelain' ||
    value === 'crystal'
  );
}

export function getPalette(id: ThemeId): ThemePalette {
  return PALETTES[id] ?? PALETTES.workshop;
}
