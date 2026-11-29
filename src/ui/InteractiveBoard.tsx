import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import {
  BOARD_HEIGHT,
  BOARD_WIDTH,
  ROPE_INITIAL,
  TRANSFER_STRIP_SENSITIVITY,
  computeBoardViewport,
  hitTestBoard,
  screenToLogical,
  yToBobLength,
  type AlignmentFlags,
  type BoardViewport,
  type FlashFeedback,
  type LaneIndex,
  type PairIndex,
  type RopeLengths,
} from '../engine';
import { BoardCanvas } from '../render';
import type { Particle } from '../runtime';
import { RADII, type ThemeId, type ThemePalette } from '../theme';

export interface InteractiveBoardProps {
  readonly palette: ThemePalette;
  readonly themeId: ThemeId;
  readonly lengths: RopeLengths;
  readonly target: RopeLengths;
  readonly band: number;
  readonly aligned: AlignmentFlags;
  readonly interactive: boolean;
  readonly stripsEnabled: boolean;
  readonly highContrast: boolean;
  readonly reducedMotion: boolean;
  readonly isTutorial: boolean;
  readonly flash: FlashFeedback | null;
  readonly particles: readonly Particle[];
  readonly cancelToken: number;
  readonly onMoveBob: (lane: LaneIndex, targetLength: number) => void;
  readonly onMovePair: (pairIndex: PairIndex, delta: number) => void;
}

type ActiveDrag =
  | { readonly kind: 'bob'; readonly lane: LaneIndex; readonly offset: number }
  | { readonly kind: 'pair'; readonly pairIndex: PairIndex; readonly startX: number; lastX: number };

interface DragVisualState {
  readonly token: number;
  readonly activeLane: LaneIndex | null;
  readonly activePair: PairIndex | null;
  readonly pairDragOffset: number;
}

class BoardGestureController {
  lengths: RopeLengths = ROPE_INITIAL;
  viewport: BoardViewport = computeBoardViewport(320, 450, BOARD_WIDTH, BOARD_HEIGHT);
  interactive = false;
  stripsEnabled = true;
  cancelToken = 0;
  drag: ActiveDrag | null = null;
  onMoveBob: (lane: LaneIndex, targetLength: number) => void = () => {};
  onMovePair: (pairIndex: PairIndex, delta: number) => void = () => {};
  onVisualChange: (visual: DragVisualState | null) => void = () => {};

  sync(
    lengths: RopeLengths,
    viewport: BoardViewport,
    interactive: boolean,
    stripsEnabled: boolean,
    onMoveBob: (lane: LaneIndex, targetLength: number) => void,
    onMovePair: (pairIndex: PairIndex, delta: number) => void,
    onVisualChange: (visual: DragVisualState | null) => void,
  ): void {
    this.lengths = lengths;
    this.viewport = viewport;
    this.interactive = interactive;
    this.stripsEnabled = stripsEnabled;
    this.onMoveBob = onMoveBob;
    this.onMovePair = onMovePair;
    this.onVisualChange = onVisualChange;
  }

  resetForCancel(cancelToken: number): void {
    this.cancelToken = cancelToken;
    this.drag = null;
  }

  clearAndNotify(): void {
    this.drag = null;
    this.onVisualChange(null);
  }

  begin(x: number, y: number): void {
    if (!this.interactive || this.drag !== null) {
      return;
    }
    const p = screenToLogical(x, y, this.viewport);
    const hit = hitTestBoard(p.x, p.y, this.lengths, this.stripsEnabled);
    if (hit.kind === 'pair') {
      this.drag = {
        kind: 'pair',
        pairIndex: hit.pairIndex,
        startX: p.x,
        lastX: p.x,
      };
      this.onVisualChange({
        token: this.cancelToken,
        activeLane: null,
        activePair: hit.pairIndex,
        pairDragOffset: 0,
      });
    } else {
      this.drag = {
        kind: 'bob',
        lane: hit.lane,
        offset: hit.offset,
      };
      this.onVisualChange({
        token: this.cancelToken,
        activeLane: hit.lane,
        activePair: null,
        pairDragOffset: 0,
      });
    }
  }

  update(x: number, y: number): void {
    const drag = this.drag;
    if (!drag || !this.interactive) {
      return;
    }
    const p = screenToLogical(x, y, this.viewport);
    if (drag.kind === 'pair') {
      const dx = (p.x - drag.lastX) * TRANSFER_STRIP_SENSITIVITY;
      drag.lastX = p.x;
      this.onVisualChange({
        token: this.cancelToken,
        activeLane: null,
        activePair: drag.pairIndex,
        pairDragOffset: p.x - drag.startX,
      });
      if (Math.abs(dx) > 0) {
        this.onMovePair(drag.pairIndex, dx);
      }
    } else {
      const targetLen = yToBobLength(p.y - drag.offset);
      this.onMoveBob(drag.lane, targetLen);
    }
  }
}

export const InteractiveBoard: React.FC<InteractiveBoardProps> = ({
  palette,
  themeId,
  lengths,
  target,
  band,
  aligned,
  interactive,
  stripsEnabled,
  highContrast,
  reducedMotion,
  isTutorial,
  flash,
  particles,
  cancelToken,
  onMoveBob,
  onMovePair,
}) => {
  const [size, setSize] = useState({ width: 320, height: 450 });
  const [dragVisual, setDragVisual] = useState<DragVisualState | null>(null);
  const [controller] = useState(() => new BoardGestureController());

  const viewport = useMemo(
    () => computeBoardViewport(size.width, size.height, BOARD_WIDTH, BOARD_HEIGHT),
    [size.width, size.height],
  );

  useEffect(() => {
    controller.sync(
      lengths,
      viewport,
      interactive,
      stripsEnabled,
      onMoveBob,
      onMovePair,
      setDragVisual,
    );
  }, [controller, lengths, viewport, interactive, stripsEnabled, onMoveBob, onMovePair]);

  // Cancel active drag cleanly whenever cancelToken or interactivity changes (no setState in effect).
  useEffect(() => {
    controller.resetForCancel(cancelToken);
  }, [controller, cancelToken, interactive]);

  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const { width, height } = event.nativeEvent.layout;
      if (width > 0 && height > 0) {
        controller.clearAndNotify();
        setSize((prev) =>
          Math.abs(prev.width - width) < 1 && Math.abs(prev.height - height) < 1
            ? prev
            : { width, height },
        );
      }
    },
    [controller],
  );

  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .runOnJS(true)
        .maxPointers(1)
        .minDistance(0)
        .onBegin((e) => controller.begin(e.x, e.y))
        .onUpdate((e) => controller.update(e.x, e.y))
        .onFinalize(() => controller.clearAndNotify()),
    [controller],
  );

  const visualActive = interactive && dragVisual?.token === cancelToken ? dragVisual : null;

  return (
    <View
      testID="game-board"
      onLayout={handleLayout}
      accessible
      accessibilityLabel="Three connected weights on shared rope. Drag any lane vertically or slide the transfer strips to align all three weights with their target zones."
      style={[
        styles.container,
        {
          backgroundColor: palette.soft,
          borderColor: palette.line,
        },
      ]}
    >
      <GestureDetector gesture={panGesture}>
        <View style={StyleSheet.absoluteFill}>
          <BoardCanvas
            viewport={viewport}
            snapshot={{
              lengths,
              target,
              band,
              aligned,
              activeLane: visualActive?.activeLane ?? null,
              activePair: visualActive?.activePair ?? null,
              pairDragOffset: visualActive?.pairDragOffset ?? 0,
              stripsEnabled,
              highContrast,
              reducedMotion,
              themeId,
              flash,
              isTutorial,
              particles,
            }}
          />
        </View>
      </GestureDetector>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    minHeight: 0,
    width: '100%',
    borderRadius: RADII.lg,
    borderWidth: 1,
    overflow: 'hidden',
  },
});
