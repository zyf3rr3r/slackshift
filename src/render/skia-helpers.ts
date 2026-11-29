import { Platform } from 'react-native';
import { Skia, matchFont, type SkFont, type SkPath } from '@shopify/react-native-skia';
import { LANE_X, bobY } from '../engine';

export interface BoardFonts {
  readonly weightValue: SkFont | null;
  readonly targetValue: SkFont | null;
  readonly laneLabel: SkFont | null;
  readonly stripLabel: SkFont | null;
  readonly flashLabel: SkFont | null;
}

function safeMatchFont(
  fontSize: number,
  fontWeight: '600' | '700' | '800' | 'bold',
): SkFont | null {
  try {
    return matchFont({
      fontFamily: Platform.select({ ios: 'Helvetica', android: 'sans-serif', default: 'sans-serif' }),
      fontSize,
      fontWeight,
    });
  } catch {
    return null;
  }
}

export function createBoardFonts(): BoardFonts {
  return {
    weightValue: safeMatchFont(12, 'bold'),
    targetValue: safeMatchFont(10, 'bold'),
    laneLabel: safeMatchFont(11, 'bold'),
    stripLabel: safeMatchFont(10, '600'),
    flashLabel: safeMatchFont(11, 'bold'),
  };
}

export function measureCenteredX(font: SkFont | null, text: string, centerX: number): number {
  if (!font) {
    return centerX;
  }
  const width = font.measureText(text).width;
  return centerX - width / 2;
}

/**
 * Precomputes half-widths for integer labels 0..200 once per font so UI-thread
 * worklets can center numeric text without calling JSI measureText per frame.
 */
export function buildHalfWidthLookup(font: SkFont | null, maxVal: number = 200): readonly number[] {
  const table: number[] = new Array(maxVal + 1).fill(9);
  if (!font) {
    return table;
  }
  for (let n = 0; n <= maxVal; n++) {
    table[n] = font.measureText(String(n)).width / 2;
  }
  return table;
}

export function buildBackdropDotsPath(width: number, height: number): SkPath {
  const builder = Skia.PathBuilder.Make();
  for (let x = 10; x < width; x += 13) {
    for (let y = 10; y < height; y += 13) {
      builder.addCircle(x, y, 0.55);
    }
  }
  return builder.detach();
}

export function buildRulerTicksPath(): SkPath {
  const builder = Skia.PathBuilder.Make();
  for (let i = 0; i < 3; i++) {
    const x = LANE_X[i]!;
    for (let v = 40; v <= 160; v += 10) {
      const yy = bobY(v);
      const tickEnd = x - 35 + (v % 20 === 0 ? 4 : 0);
      builder.moveTo(x - 41, yy);
      builder.lineTo(tickEnd, yy);
    }
  }
  return builder.detach();
}

/**
 * Static 5-spoke pulley path centered at (0, 0) for zero-allocation GPU rotation.
 */
export function buildOriginPulleySpokesPath(radius: number): SkPath {
  const builder = Skia.PathBuilder.Make();
  const inner = radius * 0.24;
  const outer = radius * 0.64;
  for (let k = 0; k < 5; k++) {
    const a = (k * Math.PI * 2) / 5;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    builder.moveTo(cos * inner, sin * inner);
    builder.lineTo(cos * outer, sin * outer);
  }
  return builder.detach();
}

/**
 * Static checkmark path relative to weight center (0, 0).
 */
export function buildOriginCheckmarkPath(): SkPath {
  const builder = Skia.PathBuilder.Make();
  builder.moveTo(-4.2, 7.2);
  builder.lineTo(-1.1, 10.3);
  builder.lineTo(5.2, 4.0);
  return builder.detach();
}

/**
 * Static directional arrow path centered at (0, 0).
 */
export function buildOriginDirectionArrowPath(pointingDown: boolean): SkPath {
  const builder = Skia.PathBuilder.Make();
  if (pointingDown) {
    builder.moveTo(0, -4.5);
    builder.lineTo(0, 4.5);
    builder.moveTo(-3.5, 1.2);
    builder.lineTo(0, 4.8);
    builder.lineTo(3.5, 1.2);
  } else {
    builder.moveTo(0, 4.5);
    builder.lineTo(0, -4.5);
    builder.moveTo(-3.5, -1.2);
    builder.lineTo(0, -4.8);
    builder.lineTo(3.5, -1.2);
  }
  return builder.detach();
}
