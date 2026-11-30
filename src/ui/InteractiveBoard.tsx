import React, { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import {
  BOARD_HEIGHT,
  BOARD_WIDTH,
  TRANSFER_STRIP_SENSITIVITY,
  computeAligned,
  computeBoardViewport,
  hitTestBoard,
  moveBob,
  movePair,
  screenToLogical,
  yToBobLength,
  type FlashFeedback,
  type LaneIndex,
  type RopeLengths,
} from '../engine';
import { BoardCanvas } from '../render';
import type { BoardSharedValues, Particle } from '../runtime';
import { RADII, type ThemeId, type ThemePalette } from '../theme';

export interface InteractiveBoardProps {
  readonly palette: ThemePalette;
  readonly themeId: ThemeId;
  readonly shared: BoardSharedValues;
  readonly interactive: boolean;
  readonly stripsEnabled: boolean;
  readonly highContrast: boolean;
  readonly reducedMotion: boolean;
  readonly isTutorial: boolean;
  readonly flash: FlashFeedback | null;
  readonly particles: readonly Particle[];
  readonly cancelToken: number;
  readonly onRopeTickAudio: () => void;
  readonly onLaneAligned: (lane: LaneIndex, lengths: RopeLengths) => void;
  readonly onCommitLengths: (lengths: RopeLengths) => void;
  readonly onClampedBlocked?: (lane: LaneIndex) => void;
  readonly onTutorialProgress?: (lengths: RopeLengths) => void;
}

export const InteractiveBoard: React.FC<InteractiveBoardProps> = memo(function InteractiveBoard({
  palette,
  themeId,
  shared,
  interactive,
  stripsEnabled,
  highContrast,
  reducedMotion,
  isTutorial,
  flash,
  particles,
  cancelToken,
  onRopeTickAudio,
  onLaneAligned,
  onCommitLengths,
  onClampedBlocked,
  onTutorialProgress,
}) {
    const [size, setSize] = useState({ width: 320, height: 450 });

    const viewport = useMemo(
      () => computeBoardViewport(size.width, size.height, BOARD_WIDTH, BOARD_HEIGHT),
      [size.width, size.height],
    );

    const vpContainerW = useSharedValue(viewport.containerWidth);
    const vpContainerH = useSharedValue(viewport.containerHeight);
    const vpScale = useSharedValue(viewport.scale);
    const vpFittedW = useSharedValue(viewport.fittedWidth);
    const vpFittedH = useSharedValue(viewport.fittedHeight);
    const vpOffsetX = useSharedValue(viewport.offsetX);
    const vpOffsetY = useSharedValue(viewport.offsetY);

    // Active pointer drag state strictly on UI thread (0=none, 1=bob, 2=pair)
    const dragKind = useSharedValue(0);
    const dragLane = useSharedValue(0);
    const dragPair = useSharedValue(0);
    const dragOffset = useSharedValue(0);
    const dragStartX = useSharedValue(0);
    const dragLastX = useSharedValue(0);
    const lastAudioMs = useSharedValue(0);
    const lastTutorialSyncMs = useSharedValue(0);

    useEffect(() => {
      vpContainerW.value = viewport.containerWidth;
      vpContainerH.value = viewport.containerHeight;
      vpScale.value = viewport.scale;
      vpFittedW.value = viewport.fittedWidth;
      vpFittedH.value = viewport.fittedHeight;
      vpOffsetX.value = viewport.offsetX;
      vpOffsetY.value = viewport.offsetY;
    }, [
      viewport,
      vpContainerW,
      vpContainerH,
      vpScale,
      vpFittedW,
      vpFittedH,
      vpOffsetX,
      vpOffsetY,
    ]);

    useEffect(() => {
      dragKind.value = 0;
      shared.activeLane.value = -1;
      shared.activePair.value = -1;
      shared.pairDragOffset.value = 0;
    }, [cancelToken, interactive, dragKind, shared]);

    const handleLayout = useCallback(
      (event: LayoutChangeEvent) => {
        const { width, height } = event.nativeEvent.layout;
        if (width > 0 && height > 0) {
          dragKind.value = 0;
          shared.activeLane.value = -1;
          shared.activePair.value = -1;
          shared.pairDragOffset.value = 0;
          setSize((prev) =>
            Math.abs(prev.width - width) < 1 && Math.abs(prev.height - height) < 1
              ? prev
              : { width, height },
          );
        }
      },
      [dragKind, shared],
    );

    const panGesture = useMemo(
      () =>
        Gesture.Pan()
          .maxPointers(1)
          .minDistance(0)
          .onBegin((e) => {
            'worklet';
            if (shared.interactive.value === 0 || dragKind.value !== 0) {
              return;
            }
            const vp = {
              containerWidth: vpContainerW.value,
              containerHeight: vpContainerH.value,
              logicalWidth: BOARD_WIDTH,
              logicalHeight: BOARD_HEIGHT,
              scale: vpScale.value,
              fittedWidth: vpFittedW.value,
              fittedHeight: vpFittedH.value,
              offsetX: vpOffsetX.value,
              offsetY: vpOffsetY.value,
            };
            const p = screenToLogical(e.x, e.y, vp);
            const current: RopeLengths = [shared.len0.value, shared.len1.value, shared.len2.value];
            const showStrips = shared.stripsEnabled.value === 1 || shared.tutorialStep.value >= 0;
            const hit = hitTestBoard(p.x, p.y, current, showStrips);
            if (hit.kind === 'pair') {
              dragKind.value = 2;
              dragPair.value = hit.pairIndex;
              dragStartX.value = p.x;
              dragLastX.value = p.x;
              shared.activePair.value = hit.pairIndex;
              shared.activeLane.value = -1;
              shared.pairDragOffset.value = 0;
            } else {
              if (shared.clampedLane.value === hit.lane && shared.tutorialStep.value < 0) {
                if (onClampedBlocked) {
                  scheduleOnRN(onClampedBlocked, hit.lane);
                }
                return;
              }
              dragKind.value = 1;
              dragLane.value = hit.lane;
              dragOffset.value = hit.offset;
              shared.activeLane.value = hit.lane;
              shared.activePair.value = -1;
              shared.pairDragOffset.value = 0;
            }
          })
          .onUpdate((e) => {
            'worklet';
            if (dragKind.value === 0 || shared.interactive.value === 0) {
              return;
            }
            const vp = {
              containerWidth: vpContainerW.value,
              containerHeight: vpContainerH.value,
              logicalWidth: BOARD_WIDTH,
              logicalHeight: BOARD_HEIGHT,
              scale: vpScale.value,
              fittedWidth: vpFittedW.value,
              fittedHeight: vpFittedH.value,
              offsetX: vpOffsetX.value,
              offsetY: vpOffsetY.value,
            };
            const p = screenToLogical(e.x, e.y, vp);
            const current: RopeLengths = [shared.len0.value, shared.len1.value, shared.len2.value];
            let next: RopeLengths = current;
            let moved = 0;

            if (dragKind.value === 2) {
              const dx = (p.x - dragLastX.value) * TRANSFER_STRIP_SENSITIVITY;
              dragLastX.value = p.x;
              shared.pairDragOffset.value = p.x - dragStartX.value;
              if (Math.abs(dx) > 0) {
                const from = dragPair.value as LaneIndex;
                const to = (dragPair.value + 1) as LaneIndex;
                const res = movePair(current, from, to, dx);
                next = res.lengths;
                moved = Math.abs(res.actual);
              }
            } else {
              const targetLen = yToBobLength(p.y - dragOffset.value);
              const res = moveBob(current, dragLane.value as LaneIndex, targetLen);
              next = res.lengths;
              moved = Math.abs(res.consumed);
            }

            if (moved > 0) {
              shared.len0.value = next[0];
              shared.len1.value = next[1];
              shared.len2.value = next[2];

              const target: RopeLengths = [
                shared.target0.value,
                shared.target1.value,
                shared.target2.value,
              ];
              const nextAligned = computeAligned(next, target, shared.band.value);
              const prev0 = shared.aligned0.value === 1;
              const prev1 = shared.aligned1.value === 1;
              const prev2 = shared.aligned2.value === 1;

              shared.aligned0.value = nextAligned[0] ? 1 : 0;
              shared.aligned1.value = nextAligned[1] ? 1 : 0;
              shared.aligned2.value = nextAligned[2] ? 1 : 0;

              const now = Date.now();
              if (now - lastAudioMs.value >= 105) {
                lastAudioMs.value = now;
                scheduleOnRN(onRopeTickAudio);
              }

              if (nextAligned[0] && !prev0) {
                scheduleOnRN(onLaneAligned, 0, next);
              } else if (nextAligned[1] && !prev1) {
                scheduleOnRN(onLaneAligned, 1, next);
              } else if (nextAligned[2] && !prev2) {
                scheduleOnRN(onLaneAligned, 2, next);
              }

              if (
                onTutorialProgress &&
                shared.tutorialStep.value >= 0 &&
                now - lastTutorialSyncMs.value >= 50
              ) {
                lastTutorialSyncMs.value = now;
                scheduleOnRN(onTutorialProgress, next);
              }
            }
          })
          .onFinalize(() => {
            'worklet';
            const wasDragging = dragKind.value !== 0;
            dragKind.value = 0;
            shared.activeLane.value = -1;
            shared.activePair.value = -1;
            shared.pairDragOffset.value = 0;
            if (wasDragging) {
              const finalLengths: RopeLengths = [
                shared.len0.value,
                shared.len1.value,
                shared.len2.value,
              ];
              scheduleOnRN(onCommitLengths, finalLengths);
            }
          }),
      [
        shared,
        dragKind,
        dragLane,
        dragPair,
        dragOffset,
        dragStartX,
        dragLastX,
        lastAudioMs,
        lastTutorialSyncMs,
        vpContainerW,
        vpContainerH,
        vpScale,
        vpFittedW,
        vpFittedH,
        vpOffsetX,
        vpOffsetY,
        onRopeTickAudio,
        onLaneAligned,
        onCommitLengths,
        onClampedBlocked,
        onTutorialProgress,
      ],
    );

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
              shared={shared}
              viewport={viewport}
              themeId={themeId}
              highContrast={highContrast}
              reducedMotion={reducedMotion}
              stripsEnabled={stripsEnabled || isTutorial}
              isTutorial={isTutorial}
              flash={flash}
              particles={particles}
            />
          </View>
        </GestureDetector>
      </View>
    );
  });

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
