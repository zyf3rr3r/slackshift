import React, { useMemo } from 'react';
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
import { DEMO_HEIGHT, DEMO_WIDTH, LANE_X, demoBobY, type BoardViewport } from '../engine';
import type { DemoRenderSnapshot } from '../runtime';
import { getPalette } from '../theme';
import { PulleyWheel } from './BoardCanvas';
import {
  buildBackdropDotsPath,
  buildBraidedFibersPath,
  createBoardFonts,
  measureCenteredX,
} from './skia-helpers';

export interface DemoCanvasProps {
  readonly snapshot: DemoRenderSnapshot;
  readonly viewport: BoardViewport;
}

const ROPE_DASH = [2, 3];

export const DemoCanvas: React.FC<DemoCanvasProps> = ({ snapshot, viewport }) => {
  const palette = getPalette(snapshot.themeId);
  const fonts = useMemo(() => createBoardFonts(), []);
  const backdropDots = useMemo(() => buildBackdropDotsPath(DEMO_WIDTH, DEMO_HEIGHT), []);
  const weightDeep = snapshot.highContrast ? palette.weightDeepHighContrast : palette.weight[2];
  const horizontalFibers = buildBraidedFibersPath(67, 33, 293, 33, snapshot.lengths[0]);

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
          <DashPathEffect intervals={ROPE_DASH} />
        </Line>
        <Path
          path={horizontalFibers}
          color={palette.fiber}
          style="stroke"
          strokeWidth={0.75}
          opacity={0.55}
        />

        {[0, 1, 2].map((i) => {
          const x = LANE_X[i]!;
          const length = snapshot.lengths[i]!;
          const y = demoBobY(length);
          const bobW = 52;
          const bobH = 43;
          const active = snapshot.activeLane === i;
          const label = String(Math.round(length));
          const fibers = buildBraidedFibersPath(x, 42, x, y - 20, length);

          return (
            <Group key={`demo-lane-${i}`}>
              {/* Vertical braided rope */}
              <Line
                p1={vec(x + 2, 44)}
                p2={vec(x + 2, y - 18)}
                color="rgba(0,0,0,0.09)"
                strokeWidth={6.5}
              />
              <Line p1={vec(x, 42)} p2={vec(x, y - 20)} color={palette.rope} strokeWidth={5} />
              <Line
                p1={vec(x - 0.8, 41.2)}
                p2={vec(x - 0.8, y - 20.8)}
                color={palette.fiber}
                strokeWidth={1.4}
              >
                <DashPathEffect intervals={ROPE_DASH} />
              </Line>
              <Path
                path={fibers}
                color={palette.fiber}
                style="stroke"
                strokeWidth={0.75}
                opacity={0.55}
              />

              {/* Weight */}
              <RoundedRect
                x={x - bobW / 2}
                y={y - bobH / 2}
                width={bobW}
                height={bobH}
                r={9}
              >
                {!snapshot.reducedMotion && (
                  <Shadow dx={0} dy={5} blur={8} color="rgba(0,0,0,0.22)" />
                )}
                <LinearGradient
                  start={vec(x - bobW / 2, y - bobH / 2)}
                  end={vec(x + bobW / 2, y + bobH / 2)}
                  colors={[palette.weight[0], palette.weight[1], weightDeep]}
                  positions={[0, 0.4, 1]}
                />
              </RoundedRect>
              <RoundedRect
                x={x - bobW / 2}
                y={y - bobH / 2}
                width={bobW}
                height={bobH}
                r={9}
                color={palette.weight[2]}
                style="stroke"
                strokeWidth={0.9}
              />
              <RoundedRect
                x={x - bobW / 2 + 5}
                y={y - bobH / 2 + 4}
                width={bobW - 10}
                height={5}
                r={2}
                color="rgba(255,255,255,0.2)"
              />
              <Circle cx={x} cy={y - bobH / 2 + 1} r={3} color={palette.metal[2]} />
              {active && (
                <RoundedRect
                  x={x - bobW / 2 - 3}
                  y={y - bobH / 2 - 3}
                  width={bobW + 6}
                  height={bobH + 6}
                  r={12}
                  color={palette.ink}
                  style="stroke"
                  strokeWidth={2}
                />
              )}
              {fonts.weightValue && (
                <SkText
                  x={measureCenteredX(fonts.weightValue, label, x)}
                  y={y + 4}
                  text={label}
                  font={fonts.weightValue}
                  color={palette.bobLabel}
                />
              )}

              {/* Pulley */}
              <PulleyWheel
                cx={x}
                cy={42}
                radius={17}
                angle={snapshot.reducedMotion ? 0 : length * 0.1}
                palette={palette}
                reducedMotion={snapshot.reducedMotion}
              />
            </Group>
          );
        })}
      </Group>
    </Canvas>
  );
};
