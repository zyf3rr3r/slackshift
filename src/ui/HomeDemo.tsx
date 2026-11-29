import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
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
  type BoardViewport,
  type LaneIndex,
  type RopeLengths,
} from '../engine';
import { DemoCanvas } from '../render';
import { RADII, TYPE, type ThemeId, type ThemePalette } from '../theme';

export interface HomeDemoProps {
  readonly palette: ThemePalette;
  readonly themeId: ThemeId;
  readonly highContrast: boolean;
  readonly reducedMotion: boolean;
}

class DemoGestureController {
  lengths: RopeLengths = DEMO_INITIAL;
  viewport: BoardViewport = computeBoardViewport(320, 210, DEMO_WIDTH, DEMO_HEIGHT);
  drag: { lane: LaneIndex; offset: number } | null = null;
  onLengths: (next: RopeLengths) => void = () => {};
  onActiveLane: (lane: LaneIndex | null) => void = () => {};

  sync(
    viewport: BoardViewport,
    lengths: RopeLengths,
    onLengths: (next: RopeLengths) => void,
    onActiveLane: (lane: LaneIndex | null) => void,
  ): void {
    this.viewport = viewport;
    this.lengths = lengths;
    this.onLengths = onLengths;
    this.onActiveLane = onActiveLane;
  }

  clear(): void {
    this.drag = null;
    this.onActiveLane(null);
  }

  begin(x: number, y: number): void {
    const p = screenToLogical(x, y, this.viewport);
    const lane = nearestLane(p.x);
    const offset = p.y - demoBobY(this.lengths[lane]);
    this.drag = { lane, offset };
    this.onActiveLane(lane);
  }

  update(x: number, y: number): void {
    if (!this.drag) {
      return;
    }
    const p = screenToLogical(x, y, this.viewport);
    const targetLen = yToDemoBobLength(p.y - this.drag.offset);
    const next = moveBob(this.lengths, this.drag.lane, targetLen).lengths;
    this.lengths = next;
    this.onLengths(next);
  }
}

export const HomeDemo: React.FC<HomeDemoProps> = ({
  palette,
  themeId,
  highContrast,
  reducedMotion,
}) => {
  const [lengths, setLengths] = useState<RopeLengths>(DEMO_INITIAL);
  const [activeLane, setActiveLane] = useState<LaneIndex | null>(null);
  const [size, setSize] = useState({ width: 320, height: 210 });
  const [controller] = useState(() => new DemoGestureController());

  const viewport = useMemo(
    () => computeBoardViewport(size.width, size.height, DEMO_WIDTH, DEMO_HEIGHT),
    [size.width, size.height],
  );

  useEffect(() => {
    controller.sync(viewport, lengths, setLengths, setActiveLane);
  }, [controller, viewport, lengths]);

  const handleLayout = useCallback(
    (event: LayoutChangeEvent) => {
      const { width, height } = event.nativeEvent.layout;
      if (width > 0 && height > 0) {
        controller.clear();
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
        .onFinalize(() => controller.clear()),
    [controller],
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
            viewport={viewport}
            snapshot={{
              lengths,
              activeLane,
              highContrast,
              reducedMotion,
              themeId,
            }}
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
};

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
