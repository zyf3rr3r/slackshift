import {
  BOARD_HEIGHT,
  BOARD_WIDTH,
  BOB_Y_OFFSET,
  BOB_Y_SCALE,
  DEMO_BOB_Y_OFFSET,
  DEMO_BOB_Y_SCALE,
  LANE_X,
  TRANSFER_STRIP_X_MID,
  TRANSFER_STRIP_Y_MIN,
} from './constants';
import type { BoardHitTarget, BoardViewport, LaneIndex, RopeLengths } from './types';

export function bobY(length: number): number {
  'worklet';
  return BOB_Y_OFFSET + length * BOB_Y_SCALE;
}

export function yToBobLength(logicalY: number): number {
  'worklet';
  return (logicalY - BOB_Y_OFFSET) / BOB_Y_SCALE;
}

export function demoBobY(length: number): number {
  'worklet';
  return DEMO_BOB_Y_OFFSET + length * DEMO_BOB_Y_SCALE;
}

export function yToDemoBobLength(logicalY: number): number {
  'worklet';
  return (logicalY - DEMO_BOB_Y_OFFSET) / DEMO_BOB_Y_SCALE;
}

export function nearestLane(logicalX: number): LaneIndex {
  'worklet';
  let best: LaneIndex = 0;
  for (let j = 1; j < 3; j++) {
    const lane = j as LaneIndex;
    if (Math.abs(LANE_X[lane] - logicalX) < Math.abs(LANE_X[best] - logicalX)) {
      best = lane;
    }
  }
  return best;
}

export function computeBoardViewport(
  containerWidth: number,
  containerHeight: number,
  logicalWidth: number = BOARD_WIDTH,
  logicalHeight: number = BOARD_HEIGHT,
): BoardViewport {
  'worklet';
  const safeW = Number.isFinite(containerWidth) && containerWidth > 0 ? containerWidth : logicalWidth;
  const safeH = Number.isFinite(containerHeight) && containerHeight > 0 ? containerHeight : logicalHeight;
  const scale = Math.min(safeW / logicalWidth, safeH / logicalHeight);
  const fittedWidth = logicalWidth * scale;
  const fittedHeight = logicalHeight * scale;
  const offsetX = (safeW - fittedWidth) / 2;
  const offsetY = (safeH - fittedHeight) / 2;

  return {
    containerWidth: safeW,
    containerHeight: safeH,
    logicalWidth,
    logicalHeight,
    scale,
    fittedWidth,
    fittedHeight,
    offsetX,
    offsetY,
  };
}

export function screenToLogical(
  x: number,
  y: number,
  viewport: BoardViewport,
): { readonly x: number; readonly y: number } {
  'worklet';
  if (!Number.isFinite(x) || !Number.isFinite(y) || viewport.scale <= 0) {
    return { x: viewport.logicalWidth / 2, y: viewport.logicalHeight / 2 };
  }
  return {
    x: (x - viewport.offsetX) / viewport.scale,
    y: (y - viewport.offsetY) / viewport.scale,
  };
}

export function hitTestBoard(
  logicalX: number,
  logicalY: number,
  lengths: RopeLengths,
  stripsEnabled: boolean,
): BoardHitTarget {
  'worklet';
  if (stripsEnabled && logicalY >= TRANSFER_STRIP_Y_MIN) {
    return {
      kind: 'pair',
      pairIndex: logicalX < TRANSFER_STRIP_X_MID ? 0 : 1,
    };
  }
  const lane = nearestLane(logicalX);
  return {
    kind: 'bob',
    lane,
    offset: logicalY - bobY(lengths[lane]),
  };
}
