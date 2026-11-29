import React, { memo, useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { useSharedValue } from 'react-native-reanimated';
import {
  DEMO_HEIGHT,
  DEMO_INITIAL,
  DEMO_WIDTH,
  computeBoardViewport,
  demoBobY,
  moveBob,
  nearestLane,
  screenToLogical,
  yToDemoBobLength,
  type LaneIndex,
  type RopeLengths,
} from '../engine';
import { DemoCanvas } from '../render';
import type { DemoSharedValues } from '../runtime';
import { RADII, TYPE, type ThemeId, type ThemePalette } from '../theme';

export interface HomeDemoProps {
  readonly palette: ThemePalette;
  readonly themeId: ThemeId;
  readonly highContrast: boolean;
  readonly reducedMotion: boolean;
}

export const HomeDemo: React.FC<HomeDemoProps> = memo(function HomeDemo({
  palette,
  themeId,
  highContrast,
  reducedMotion,
}) {
    const [size, setSize] = useState({ width: 320, height: 210 });

    const len0 = useSharedValue(DEMO_INITIAL[0]);
    const len1 = useSharedValue(DEMO_INITIAL[1]);
    const len2 = useSharedValue(DEMO_INITIAL[2]);
    const activeLane = useSharedValue(-1);
    const reducedMotionSv = useSharedValue(reducedMotion ? 1 : 0);

    const shared: DemoSharedValues = useMemo(
      () => ({ len0, len1, len2, activeLane, reducedMotion: reducedMotionSv }),
      [len0, len1, len2, activeLane, reducedMotionSv],
    );

    const viewport = useMemo(
      () => computeBoardViewport(size.width, size.height, DEMO_WIDTH, DEMO_HEIGHT),
      [size.width, size.height],
    );

    const vpContainerW = useSharedValue(viewport.containerWidth);
    const vpContainerH = useSharedValue(viewport.containerHeight);
    const vpScale = useSharedValue(viewport.scale);
    const vpFittedW = useSharedValue(viewport.fittedWidth);
    const vpFittedH = useSharedValue(viewport.fittedHeight);
    const vpOffsetX = useSharedValue(viewport.offsetX);
    const vpOffsetY = useSharedValue(viewport.offsetY);

    const dragActive = useSharedValue(0);
    const dragLane = useSharedValue(0);
    const dragOffset = useSharedValue(0);

    useEffect(() => {
      reducedMotionSv.value = reducedMotion ? 1 : 0;
    }, [reducedMotion, reducedMotionSv]);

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

    const handleLayout = useCallback(
      (event: LayoutChangeEvent) => {
        const { width, height } = event.nativeEvent.layout;
        if (width > 0 && height > 0) {
          dragActive.value = 0;
          activeLane.value = -1;
          setSize((prev) =>
            Math.abs(prev.width - width) < 1 && Math.abs(prev.height - height) < 1
              ? prev
              : { width, height },
          );
        }
      },
      [dragActive, activeLane],
    );

    const panGesture = useMemo(
      () =>
        Gesture.Pan()
          .maxPointers(1)
          .minDistance(0)
          .onBegin((e) => {
            'worklet';
            const vp = {
              containerWidth: vpContainerW.value,
              containerHeight: vpContainerH.value,
              logicalWidth: DEMO_WIDTH,
              logicalHeight: DEMO_HEIGHT,
              scale: vpScale.value,
              fittedWidth: vpFittedW.value,
              fittedHeight: vpFittedH.value,
              offsetX: vpOffsetX.value,
              offsetY: vpOffsetY.value,
            };
            const p = screenToLogical(e.x, e.y, vp);
            const lane = nearestLane(p.x);
            const current: RopeLengths = [len0.value, len1.value, len2.value];
            dragActive.value = 1;
            dragLane.value = lane;
            dragOffset.value = p.y - demoBobY(current[lane]);
            activeLane.value = lane;
          })
          .onUpdate((e) => {
            'worklet';
            if (dragActive.value === 0) {
              return;
            }
            const vp = {
              containerWidth: vpContainerW.value,
              containerHeight: vpContainerH.value,
              logicalWidth: DEMO_WIDTH,
              logicalHeight: DEMO_HEIGHT,
              scale: vpScale.value,
              fittedWidth: vpFittedW.value,
              fittedHeight: vpFittedH.value,
              offsetX: vpOffsetX.value,
              offsetY: vpOffsetY.value,
            };
            const p = screenToLogical(e.x, e.y, vp);
            const current: RopeLengths = [len0.value, len1.value, len2.value];
            const targetLen = yToDemoBobLength(p.y - dragOffset.value);
            const next = moveBob(current, dragLane.value as LaneIndex, targetLen).lengths;
            len0.value = next[0];
            len1.value = next[1];
            len2.value = next[2];
          })
          .onFinalize(() => {
            'worklet';
            dragActive.value = 0;
            activeLane.value = -1;
          }),
      [
        len0,
        len1,
        len2,
        activeLane,
        dragActive,
        dragLane,
        dragOffset,
        vpContainerW,
        vpContainerH,
        vpScale,
        vpFittedW,
        vpFittedH,
        vpOffsetX,
        vpOffsetY,
      ],
    );

    return (
      <View
        testID="home-demo"
        onLayout={handleLayout}
        accessible
        accessibilityLabel="Interactive three-weight rope demonstration. Touch and drag any weight."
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
            <DemoCanvas
              shared={shared}
              viewport={viewport}
              themeId={themeId}
              highContrast={highContrast}
              reducedMotion={reducedMotion}
            />
          </View>
        </GestureDetector>
        <Text
          pointerEvents="none"
          style={[TYPE.caption, styles.caption, { color: palette.muted }]}
        >
          Touch and drag any weight
        </Text>
      </View>
    );
  });

const styles = StyleSheet.create({
  container: {
    width: '100%',
    flex: 1,
    minHeight: 150,
    maxHeight: 260,
    borderRadius: RADII.lg,
    borderWidth: 1,
    overflow: 'hidden',
  },
  caption: {
    position: 'absolute',
    bottom: 8,
    left: 0,
    right: 0,
    textAlign: 'center',
  },
});
