import React, { memo, useMemo } from 'react';
import {
  Canvas,
  Circle,
  DashPathEffect,
  Group,
  Line,
  LinearGradient,
  Path,
  Rect,
  RoundedRect,
  Shadow,
  Text as SkText,
  vec,
} from '@shopify/react-native-skia';
import { useDerivedValue, type SharedValue } from 'react-native-reanimated';
import { DEMO_HEIGHT, DEMO_WIDTH, LANE_X, demoBobY, type BoardViewport } from '../engine';
import type { DemoSharedValues } from '../runtime';
import { getPalette, type ThemeId, type ThemePalette } from '../theme';
import { PulleyWheel } from './BoardCanvas';
import { buildBackdropDotsPath, buildHalfWidthLookup, createBoardFonts, type BoardFonts } from './skia-helpers';

export interface DemoCanvasProps {
  readonly shared: DemoSharedValues;
  readonly viewport: BoardViewport;
  readonly themeId: ThemeId;
  readonly highContrast: boolean;
  readonly reducedMotion: boolean;
}

const ROPE_DASH = [2, 3];
const ROPE_BRAID_DASH = [1.5, 3.5];

interface DemoLaneProps {
  readonly index: 0 | 1 | 2;
  readonly lenSv: SharedValue<number>;
  readonly activeLaneSv: SharedValue<number>;
  readonly reducedMotionSv: SharedValue<number>;
  readonly palette: ThemePalette;
  readonly weightDeep: string;
  readonly reducedMotion: boolean;
  readonly fonts: BoardFonts;
  readonly bobHalfWidths: readonly number[];
}

const DemoLane: React.FC<DemoLaneProps> = memo(function DemoLane({
  index,
  lenSv,
  activeLaneSv,
  reducedMotionSv,
  palette,
  weightDeep,
  reducedMotion,
  fonts,
  bobHalfWidths,
}) {
    const x = LANE_X[index]!;
    const bobW = 52;
    const bobH = 43;

    const ropeShadowEnd = useDerivedValue(() => vec(x + 2, demoBobY(lenSv.value) - 18));
    const ropeEnd = useDerivedValue(() => vec(x, demoBobY(lenSv.value) - 20));
    const ropeFiberEnd = useDerivedValue(() => vec(x - 0.8, demoBobY(lenSv.value) - 20.8));
    const ropeBraidEnd = useDerivedValue(() => vec(x + 0.8, demoBobY(lenSv.value) - 20));
    const ropePhase = useDerivedValue(() => lenSv.value);

    const bobTransform = useDerivedValue(() => [{ translateY: demoBobY(lenSv.value) }]);
    const activeRingOpacity = useDerivedValue(() => (activeLaneSv.value === index ? 1 : 0));
    const bobLabelText = useDerivedValue(() => String(Math.round(lenSv.value)));
    const bobLabelX = useDerivedValue(() => {
      const rounded = Math.max(0, Math.min(200, Math.round(lenSv.value)));
      return x - (bobHalfWidths[rounded] ?? 10);
    });

    return (
      <Group>
        <Line p1={vec(x + 2, 44)} p2={ropeShadowEnd} color="rgba(0,0,0,0.09)" strokeWidth={6.5} />
        <Line p1={vec(x, 42)} p2={ropeEnd} color={palette.rope} strokeWidth={5} />
        <Line p1={vec(x - 0.8, 41.2)} p2={ropeFiberEnd} color={palette.fiber} strokeWidth={1.4}>
          <DashPathEffect intervals={ROPE_DASH} phase={ropePhase} />
        </Line>
        <Line
          p1={vec(x + 0.8, 42)}
          p2={ropeBraidEnd}
          color={palette.fiber}
          strokeWidth={1.1}
          opacity={0.45}
        >
          <DashPathEffect intervals={ROPE_BRAID_DASH} phase={ropePhase} />
        </Line>

        <Group transform={bobTransform}>
          <RoundedRect x={x - bobW / 2} y={-bobH / 2} width={bobW} height={bobH} r={9}>
            {!reducedMotion && <Shadow dx={0} dy={5} blur={8} color="rgba(0,0,0,0.22)" />}
            <LinearGradient
              start={vec(x - bobW / 2, -bobH / 2)}
              end={vec(x + bobW / 2, bobH / 2)}
              colors={[palette.weight[0], palette.weight[1], weightDeep]}
              positions={[0, 0.4, 1]}
            />
          </RoundedRect>
          <RoundedRect
            x={x - bobW / 2}
            y={-bobH / 2}
            width={bobW}
            height={bobH}
            r={9}
            color={palette.weight[2]}
            style="stroke"
            strokeWidth={0.9}
          />
          <RoundedRect
            x={x - bobW / 2 + 5}
            y={-bobH / 2 + 4}
            width={bobW - 10}
            height={5}
            r={2}
            color="rgba(255,255,255,0.2)"
          />
          <Circle cx={x} cy={-bobH / 2 + 1} r={3} color={palette.metal[2]} />
          <RoundedRect
            x={x - bobW / 2 - 3}
            y={-bobH / 2 - 3}
            width={bobW + 6}
            height={bobH + 6}
            r={12}
            color={palette.ink}
            style="stroke"
            strokeWidth={2}
            opacity={activeRingOpacity}
          />
          {fonts.weightValue && (
            <SkText
              x={bobLabelX}
              y={4}
              text={bobLabelText}
              font={fonts.weightValue}
              color={palette.bobLabel}
            />
          )}
        </Group>

        <PulleyWheel
          cx={x}
          cy={42}
          radius={17}
          lenSv={lenSv}
          reducedMotionSv={reducedMotionSv}
          angleOffset={0}
          angleFactor={0.1}
          palette={palette}
          reducedMotion={reducedMotion}
        />
      </Group>
    );
  });

export const DemoCanvas: React.FC<DemoCanvasProps> = memo(function DemoCanvas({
  shared,
  viewport,
  themeId,
  highContrast,
  reducedMotion,
}) {
    const palette = getPalette(themeId);
    const fonts = useMemo(() => createBoardFonts(), []);
    const bobHalfWidths = useMemo(() => buildHalfWidthLookup(fonts.weightValue), [fonts.weightValue]);
    const backdropDots = useMemo(() => buildBackdropDotsPath(DEMO_WIDTH, DEMO_HEIGHT), []);
    const weightDeep = highContrast ? palette.weightDeepHighContrast : palette.weight[2];
    const horizPhase = useDerivedValue(() => shared.len0.value);
    const lenSvs = [shared.len0, shared.len1, shared.len2] as const;

    return (
      <Canvas
        style={{
          width: viewport.containerWidth,
          height: viewport.containerHeight,
        }}
      >
        <Group
          transform={[
            { translateX: viewport.offsetX },
            { translateY: viewport.offsetY },
            { scale: viewport.scale },
          ]}
        >
          <Rect x={0} y={0} width={DEMO_WIDTH} height={DEMO_HEIGHT}>
            <LinearGradient
              start={vec(0, 0)}
              end={vec(DEMO_WIDTH, DEMO_HEIGHT)}
              colors={[palette.paper, palette.soft]}
            />
          </Rect>
          <Path path={backdropDots} color={palette.muted} opacity={0.14} />

          {/* Brass top beam */}
          <RoundedRect x={35} y={23} width={290} height={25} r={9} color={palette.metal[2]} />
          <RoundedRect x={36} y={23} width={288} height={19} r={8}>
            <LinearGradient
              start={vec(0, 23)}
              end={vec(0, 43)}
              colors={[palette.metal[0], palette.metal[1]]}
            />
          </RoundedRect>

          {/* Horizontal connecting rope */}
          <Line p1={vec(67, 35)} p2={vec(293, 35)} color="rgba(0,0,0,0.09)" strokeWidth={6.5} />
          <Line p1={vec(67, 33)} p2={vec(293, 33)} color={palette.rope} strokeWidth={5} />
          <Line p1={vec(66.2, 32.2)} p2={vec(292.2, 32.2)} color={palette.fiber} strokeWidth={1.4}>
            <DashPathEffect intervals={ROPE_DASH} phase={horizPhase} />
          </Line>

          {([0, 1, 2] as const).map((i) => (
            <DemoLane
              key={`demo-lane-${i}`}
              index={i}
              lenSv={lenSvs[i]}
              activeLaneSv={shared.activeLane}
              reducedMotionSv={shared.reducedMotion}
              palette={palette}
              weightDeep={weightDeep}
              reducedMotion={reducedMotion}
              fonts={fonts}
              bobHalfWidths={bobHalfWidths}
            />
          ))}
        </Group>
      </Canvas>
    );
  },
);
