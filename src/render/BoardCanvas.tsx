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
import {
  BOARD_HEIGHT,
  BOARD_WIDTH,
  BOB_Y_SCALE,
  LANE_LABELS,
  LANE_X,
  bobY,
  clamp,
  type BoardViewport,
} from '../engine';
import type { BoardRenderSnapshot } from '../runtime';
import { getPalette, type ThemePalette } from '../theme';
import {
  buildBackdropDotsPath,
  buildBraidedFibersPath,
  buildCheckmarkPath,
  buildDirectionArrowPath,
  buildPulleySpokesPath,
  buildRulerTicksPath,
  createBoardFonts,
  measureCenteredX,
} from './skia-helpers';

export interface BoardCanvasProps {
  readonly snapshot: BoardRenderSnapshot;
  readonly viewport: BoardViewport;
}

const ROPE_DASH = [2, 3];
const TARGET_DASH = [3, 3];

interface BraidedRopeProps {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  phase: number;
  palette: ThemePalette;
}

const BraidedRope: React.FC<BraidedRopeProps> = ({ x1, y1, x2, y2, phase, palette }) => {
  const fibers = buildBraidedFibersPath(x1, y1, x2, y2, phase);
  return (
    <Group>
      <Line
        p1={vec(x1 + 2, y1 + 2)}
        p2={vec(x2 + 2, y2 + 2)}
        color="rgba(0,0,0,0.09)"
        strokeWidth={6.5}
        strokeCap="round"
      />
      <Line
        p1={vec(x1, y1)}
        p2={vec(x2, y2)}
        color={palette.rope}
        strokeWidth={5}
        strokeCap="round"
      />
      <Line
        p1={vec(x1 - 0.8, y1 - 0.8)}
        p2={vec(x2 - 0.8, y2 - 0.8)}
        color={palette.fiber}
        strokeWidth={1.4}
        strokeCap="round"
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
    </Group>
  );
};

interface PulleyWheelProps {
  cx: number;
  cy: number;
  radius: number;
  angle: number;
  palette: ThemePalette;
  reducedMotion: boolean;
}

export const PulleyWheel: React.FC<PulleyWheelProps> = ({
  cx,
  cy,
  radius,
  angle,
  palette,
  reducedMotion,
}) => {
  const spokes = buildPulleySpokesPath(cx, cy, radius, angle);
  return (
    <Group>
      <Circle cx={cx} cy={cy} r={radius + 2} color={palette.metal[2]}>
        {!reducedMotion && <Shadow dx={0} dy={3} blur={5} color="rgba(0,0,0,0.22)" />}
      </Circle>
      <Circle cx={cx} cy={cy} r={radius}>
        <LinearGradient
          start={vec(cx - radius, cy - radius)}
          end={vec(cx + radius, cy + radius)}
          colors={[palette.metal[0], palette.metal[1], palette.metal[2]]}
          positions={[0, 0.5, 1]}
        />
      </Circle>
      <Circle cx={cx} cy={cy} r={radius * 0.75} color={palette.metal[1]} />
      <Circle
        cx={cx}
        cy={cy}
        r={radius * 0.75}
        color={palette.metal[0]}
        style="stroke"
        strokeWidth={1}
      />
      <Path
        path={spokes}
        color={palette.metal[2]}
        style="stroke"
        strokeWidth={4}
        strokeCap="round"
      />
      <Circle cx={cx} cy={cy} r={radius * 0.22} color={palette.metal[2]} />
      <Circle
        cx={cx}
        cy={cy}
        r={radius * 0.22}
        color={palette.metal[0]}
        style="stroke"
        strokeWidth={1}
      />
      <Circle cx={cx - 1} cy={cy - 1} r={radius * 0.08} color={palette.metal[0]} />
    </Group>
  );
};

export const BoardCanvas: React.FC<BoardCanvasProps> = ({ snapshot, viewport }) => {
  const palette = getPalette(snapshot.themeId);
  const fonts = useMemo(() => createBoardFonts(), []);
  const backdropDots = useMemo(() => buildBackdropDotsPath(BOARD_WIDTH, BOARD_HEIGHT), []);
  const rulerTicks = useMemo(() => buildRulerTicksPath(), []);

  const targetColor = snapshot.highContrast ? palette.targetHighContrast : palette.target;
  const weightDeep = snapshot.highContrast ? palette.weightDeepHighContrast : palette.weight[2];
  const halfBand = snapshot.band * BOB_Y_SCALE;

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
        {/* Backdrop surface with subtle workshop dot grain */}
        <Rect x={0} y={0} width={BOARD_WIDTH} height={BOARD_HEIGHT}>
          <LinearGradient
            start={vec(0, 0)}
            end={vec(BOARD_WIDTH, BOARD_HEIGHT)}
            colors={[palette.paper, palette.soft]}
          />
        </Rect>
        <Path path={backdropDots} color={palette.muted} opacity={0.14} />

        {/* Three recessed lanes */}
        {[0, 1, 2].map((i) => {
          const x = LANE_X[i]!;
          return (
            <Group key={`lane-${i}`}>
              <RoundedRect x={x - 45} y={66} width={90} height={365} r={14} color={palette.lane} />
              <RoundedRect
                x={x - 42}
                y={69}
                width={84}
                height={359}
                r={12}
                color={palette.paper}
                style="stroke"
                strokeWidth={0.8}
              />
            </Group>
          );
        })}

        {/* Precision ruler ticks (batched single draw call) */}
        <Path
          path={rulerTicks}
          color={palette.muted}
          style="stroke"
          strokeWidth={0.65}
          opacity={0.78}
        />

        {/* Targets, ropes, weights, and lane headers */}
        {[0, 1, 2].map((i) => {
          const x = LANE_X[i]!;
          const length = snapshot.lengths[i]!;
          const target = snapshot.target[i]!;
          const y = bobY(length);
          const ty = bobY(target);
          const ok = snapshot.aligned[i]!;
          const active = snapshot.activeLane === i;

          const zoneTop = Math.max(70, ty - halfBand);
          const zoneBottom = Math.min(428, ty + halfBand);
          const zoneHeight = Math.max(2, zoneBottom - zoneTop);

          const diffY = ty - y;
          const arrowY = clamp(ty + (diffY > 0 ? halfBand + 11 : -halfBand - 11), 85, 418);
          const targetText = String(Math.round(target));
          const targetLabelY = clamp(ty - halfBand - 6, 82, 422);

          const bobW = 48;
          const bobH = 37;
          const bobLabel = String(Math.round(length));

          return (
            <Group key={`actor-${i}`}>
              {/* Target slot fill + border + dashed centerline */}
              <RoundedRect
                x={x - 39}
                y={zoneTop}
                width={78}
                height={zoneHeight}
                r={6}
                color={targetColor}
                opacity={ok ? 0.34 : 0.19}
              />
              <RoundedRect
                x={x - 39}
                y={zoneTop}
                width={78}
                height={zoneHeight}
                r={6}
                color={targetColor}
                style="stroke"
                strokeWidth={ok ? 2 : 1}
              />
              <Line
                p1={vec(x - 34, ty)}
                p2={vec(x + 34, ty)}
                color={targetColor}
                strokeWidth={1}
              >
                <DashPathEffect intervals={TARGET_DASH} />
              </Line>

              {/* Directional arrow when outside band (color-independent cue) */}
              {!ok && (
                <Path
                  path={buildDirectionArrowPath(x, arrowY, diffY > 0)}
                  color={targetColor}
                  style="stroke"
                  strokeWidth={1.8}
                  strokeCap="round"
                  strokeJoin="round"
                />
              )}

              {/* Target numeric marker */}
              {fonts.targetValue && (
                <SkText
                  x={measureCenteredX(fonts.targetValue, targetText, x + 26)}
                  y={targetLabelY}
                  text={targetText}
                  font={fonts.targetValue}
                  color={palette.ink}
                />
              )}

              {/* Vertical braided rope */}
              <BraidedRope
                x1={x}
                y1={54}
                x2={x}
                y2={y - 18}
                phase={length}
                palette={palette}
              />

              {/* Beveled weight (bob) */}
              <Group>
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
                {/* Top specular highlight & bottom bevel */}
                <RoundedRect
                  x={x - bobW / 2 + 5}
                  y={y - bobH / 2 + 4}
                  width={bobW - 10}
                  height={5}
                  r={2}
                  color="rgba(255,255,255,0.2)"
                />
                <RoundedRect
                  x={x - bobW / 2 + 5}
                  y={y + bobH / 2 - 6}
                  width={bobW - 10}
                  height={2}
                  r={1}
                  color="rgba(0,0,0,0.12)"
                />
                {/* Top brass eyelet */}
                <Circle cx={x} cy={y - bobH / 2 + 1} r={3} color={palette.metal[2]} />
                <Circle
                  cx={x}
                  cy={y - bobH / 2 + 1}
                  r={3}
                  color={palette.metal[0]}
                  style="stroke"
                  strokeWidth={1}
                />

                {/* Active drag or aligned outer ring */}
                {(active || ok) && (
                  <RoundedRect
                    x={x - bobW / 2 - 3}
                    y={y - bobH / 2 - 3}
                    width={bobW + 6}
                    height={bobH + 6}
                    r={12}
                    color={ok ? targetColor : palette.ink}
                    style="stroke"
                    strokeWidth={2}
                  />
                )}

                {/* Weight numeric readout */}
                {fonts.weightValue && (
                  <SkText
                    x={measureCenteredX(fonts.weightValue, bobLabel, x)}
                    y={y + (ok ? 0 : 4)}
                    text={bobLabel}
                    font={fonts.weightValue}
                    color={palette.bobLabel}
                  />
                )}

                {/* Color-independent checkmark when aligned */}
                {ok && (
                  <Path
                    path={buildCheckmarkPath(x, y)}
                    color={palette.bobLabel}
                    style="stroke"
                    strokeWidth={1.9}
                    strokeCap="round"
                    strokeJoin="round"
                  />
                )}
              </Group>

              {/* Lane label A / B / C */}
              {fonts.laneLabel && (
                <SkText
                  x={measureCenteredX(fonts.laneLabel, LANE_LABELS[i]!, x)}
                  y={28}
                  text={LANE_LABELS[i]!}
                  font={fonts.laneLabel}
                  color={palette.muted}
                />
              )}
            </Group>
          );
        })}

        {/* Top machined metal beam + horizontal rope + 3 rotating 5-spoke pulleys */}
        <RoundedRect x={19} y={35} width={322} height={29} r={9} color={palette.metal[2]} />
        <RoundedRect x={20} y={35} width={320} height={23} r={8}>
          <LinearGradient
            start={vec(0, 35)}
            end={vec(0, 58)}
            colors={[palette.metal[0], palette.metal[1]]}
          />
        </RoundedRect>
        <BraidedRope
          x1={67}
          y1={45}
          x2={293}
          y2={45}
          phase={snapshot.lengths[0] - snapshot.lengths[2]}
          palette={palette}
        />
        {[0, 1, 2].map((i) => (
          <PulleyWheel
            key={`pulley-${i}`}
            cx={LANE_X[i]!}
            cy={54}
            radius={18}
            angle={snapshot.reducedMotion ? 0 : (snapshot.lengths[i]! - 100) * 0.12}
            palette={palette}
            reducedMotion={snapshot.reducedMotion}
          />
        ))}

        {/* Optional horizontal rope transfer strips */}
        {snapshot.stripsEnabled ? (
          [0, 1].map((i) => {
            const sx = 20 + i * 164;
            const label = i === 0 ? 'A ↔ B' : 'B ↔ C';
            const isDraggingThis = snapshot.activePair === i;
            const thumbDx = isDraggingThis ? clamp(snapshot.pairDragOffset, -47, 47) : 0;
            return (
              <Group key={`strip-${i}`}>
                <RoundedRect x={sx} y={452} width={156} height={45} r={10} color={palette.paper} />
                <RoundedRect
                  x={sx}
                  y={452}
                  width={156}
                  height={45}
                  r={10}
                  color={isDraggingThis ? palette.accent : palette.line}
                  style="stroke"
                  strokeWidth={isDraggingThis ? 1.8 : 1}
                />
                {fonts.stripLabel && (
                  <SkText
                    x={measureCenteredX(fonts.stripLabel, label, sx + 78)}
                    y={467}
                    text={label}
                    font={fonts.stripLabel}
                    color={palette.muted}
                  />
                )}
                <Line
                  p1={vec(sx + 21, 482)}
                  p2={vec(sx + 135, 482)}
                  color={palette.line}
                  strokeWidth={3}
                  strokeCap="round"
                />
                <Circle cx={sx + 78 + thumbDx} cy={482} r={8} color={palette.metal[1]} />
                <Circle
                  cx={sx + 78 + thumbDx}
                  cy={482}
                  r={8}
                  color={palette.metal[0]}
                  style="stroke"
                  strokeWidth={1.2}
                />
              </Group>
            );
          })
        ) : (
          fonts.stripLabel && (
            <SkText
              x={measureCenteredX(fonts.stripLabel, 'Drag directly on any lane', 180)}
              y={480}
              text="Drag directly on any lane"
              font={fonts.stripLabel}
              color={palette.muted}
            />
          )
        )}

        {/* Bounded feedback particles */}
        {snapshot.particles.map((p, idx) => (
          <Circle
            key={`p-${idx}`}
            cx={p.x}
            cy={p.y}
            r={2.2}
            color={p.good ? targetColor : palette.miss}
            opacity={clamp(p.remaining / 0.4, 0, 1)}
          />
        ))}

        {/* Compact non-obstructing result flash pill */}
        {snapshot.flash && !snapshot.isTutorial && (
          <Group>
            <RoundedRect x={109} y={5} width={142} height={24} r={12} color={palette.paper} />
            <RoundedRect
              x={109}
              y={5}
              width={142}
              height={24}
              r={12}
              color={palette.line}
              style="stroke"
              strokeWidth={1}
            />
            {fonts.flashLabel && (
              <SkText
                x={measureCenteredX(fonts.flashLabel, snapshot.flash.text, 180)}
                y={21}
                text={snapshot.flash.text}
                font={fonts.flashLabel}
                color={snapshot.flash.good ? palette.accent : palette.miss}
              />
            )}
          </Group>
        )}
      </Group>
    </Canvas>
  );
};
