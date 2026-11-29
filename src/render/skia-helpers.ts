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

export function buildBraidedFibersPath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  phase: number,
): SkPath {
  const builder = Skia.PathBuilder.Make();
  const len = Math.hypot(x2 - x1, y2 - y1);
  if (len <= 2) {
    return builder.detach();
  }
  const dx = (x2 - x1) / len;
  const dy = (y2 - y1) / len;
  const offset = ((phase % 5) + 5) % 5;

  for (let p = 3 + offset; p < len - 2; p += 5) {
    const ax = x1 + p * dx;
    const ay = y1 + p * dy;
    builder.moveTo(ax - dy * 1.9, ay + dx * 1.9);
    builder.lineTo(ax + dx * 2.4 + dy * 1.9, ay + dy * 2.4 - dx * 1.9);
  }
  return builder.detach();
}

export function buildCheckmarkPath(cx: number, cy: number): SkPath {
  const builder = Skia.PathBuilder.Make();
  builder.moveTo(cx - 4.2, cy + 7.2);
  builder.lineTo(cx - 1.1, cy + 10.3);
  builder.lineTo(cx + 5.2, cy + 4.0);
  return builder.detach();
}

export function buildDirectionArrowPath(cx: number, cy: number, pointingDown: boolean): SkPath {
  const builder = Skia.PathBuilder.Make();
  if (pointingDown) {
    builder.moveTo(cx, cy - 4.5);
    builder.lineTo(cx, cy + 4.5);
    builder.moveTo(cx - 3.5, cy + 1.2);
    builder.lineTo(cx, cy + 4.8);
    builder.lineTo(cx + 3.5, cy + 1.2);
  } else {
    builder.moveTo(cx, cy + 4.5);
    builder.lineTo(cx, cy - 4.5);
    builder.moveTo(cx - 3.5, cy - 1.2);
    builder.lineTo(cx, cy - 4.8);
    builder.lineTo(cx + 3.5, cy - 1.2);
  }
  return builder.detach();
}

export function buildPulleySpokesPath(cx: number, cy: number, radius: number, angle: number): SkPath {
  const builder = Skia.PathBuilder.Make();
  const inner = radius * 0.24;
  const outer = radius * 0.64;
  for (let k = 0; k < 5; k++) {
    const a = angle + (k * Math.PI * 2) / 5;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    builder.moveTo(cx + cos * inner, cy + sin * inner);
    builder.lineTo(cx + cos * outer, cy + sin * outer);
  }
  return builder.detach();
}
