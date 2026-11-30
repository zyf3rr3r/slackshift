import React, { memo, useEffect, useMemo } from 'react';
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
  Easing,
  cancelAnimation,
  useDerivedValue,
  useSharedValue,
  withRepeat,
  withTiming,
  type SharedValue,
} from 'react-native-reanimated';
import {
  BOARD_HEIGHT,
  BOARD_WIDTH,
  BOB_Y_SCALE,
  GOLDEN_PIN_FRACTION,
  LANE_LABELS,
  LANE_X,
  bobY,
  clamp,
  type BoardViewport,
  type FlashFeedback,
} from '../engine';
import type { BoardSharedValues, Particle } from '../runtime';
import { getPalette, type ThemeId, type ThemePalette } from '../theme';
import {
  buildBackdropDotsPath,
  buildHalfWidthLookup,
  buildOriginCheckmarkPath,
  buildOriginDirectionArrowPath,
  buildOriginPulleySpokesPath,
  buildRulerTicksPath,
  createBoardFonts,
  measureCenteredX,
  type BoardFonts,
} from './skia-helpers';

export interface BoardCanvasProps {
  readonly shared: BoardSharedValues;
  readonly viewport: BoardViewport;
  readonly themeId: ThemeId;
  readonly highContrast: boolean;
  readonly reducedMotion: boolean;
  readonly stripsEnabled: boolean;
  readonly isTutorial: boolean;
  readonly flash: FlashFeedback | null;
  readonly particles: readonly Particle[];
}

const ROPE_DASH = [2, 3];
const ROPE_BRAID_DASH = [1.5, 3.5];
const TARGET_DASH = [3, 3];
const GOLD_COLOR = '#d49422';
const CLAMP_COLOR = '#b86828';

export interface PulleyWheelProps {
  readonly laneIndex?: 0 | 1 | 2;
  readonly cx: number;
  readonly cy: number;
  readonly radius: number;
  readonly lenSv: SharedValue<number>;
  readonly clampedLaneSv?: SharedValue<number>;
  readonly tutorialStepSv?: SharedValue<number>;
  readonly reducedMotionSv: SharedValue<number>;
  readonly angleOffset: number;
  readonly angleFactor: number;
  readonly palette: ThemePalette;
  readonly reducedMotion: boolean;
}

export const PulleyWheel: React.FC<PulleyWheelProps> = memo(function PulleyWheel({
  laneIndex = 0,
  cx,
  cy,
  radius,
  lenSv,
  clampedLaneSv,
  tutorialStepSv,
  reducedMotionSv,
  angleOffset,
  angleFactor,
  palette,
  reducedMotion,
}) {
    const spokes = useMemo(() => buildOriginPulleySpokesPath(radius), [radius]);
    const originVec = useMemo(() => vec(cx, cy), [cx, cy]);
    const spokesTransform = useDerivedValue(() => [
      {
        rotate: reducedMotionSv.value ? 0 : (lenSv.value - angleOffset) * angleFactor,
      },
    ]);
    const clampedOpacity = useDerivedValue(() =>
      clampedLaneSv &&
      tutorialStepSv &&
      clampedLaneSv.value === laneIndex &&
      tutorialStepSv.value < 0
        ? 1
        : 0,
    );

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
        <Group origin={originVec} transform={spokesTransform}>
          <Group transform={[{ translateX: cx }, { translateY: cy }]}>
            <Path
              path={spokes}
              color={palette.metal[2]}
              style="stroke"
              strokeWidth={4}
              strokeCap="round"
            />
          </Group>
        </Group>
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

        {/* Brass clamp collar & lock pin when this pulley is clamped */}
        <Group opacity={clampedOpacity}>
          <Circle
            cx={cx}
            cy={cy}
            r={radius + 4}
            color={CLAMP_COLOR}
            style="stroke"
            strokeWidth={2.6}
          />
          <Line
            p1={vec(cx - 8, cy - 8)}
            p2={vec(cx + 8, cy + 8)}
            color={CLAMP_COLOR}
            style="stroke"
            strokeWidth={3}
            strokeCap="round"
          />
          <Line
            p1={vec(cx + 8, cy - 8)}
            p2={vec(cx - 8, cy + 8)}
            color={CLAMP_COLOR}
            style="stroke"
            strokeWidth={3}
            strokeCap="round"
          />
        </Group>
      </Group>
    );
  });

interface LaneActorProps {
  readonly index: 0 | 1 | 2;
  readonly lenSv: SharedValue<number>;
  readonly targetSv: SharedValue<number>;
  readonly bandSv: SharedValue<number>;
  readonly alignedSv: SharedValue<number>;
  readonly activeLaneSv: SharedValue<number>;
  readonly lockProgressSv: SharedValue<number>;
  readonly goldenLaneSv: SharedValue<number>;
  readonly clampedLaneSv: SharedValue<number>;
  readonly driftLaneASv: SharedValue<number>;
  readonly driftLaneBSv: SharedValue<number>;
  readonly tutorialStepSv: SharedValue<number>;
  readonly coachPhaseSv: SharedValue<number>;
  readonly palette: ThemePalette;
  readonly targetColor: string;
  readonly weightDeep: string;
  readonly reducedMotion: boolean;
  readonly fonts: BoardFonts;
  readonly bobHalfWidths: readonly number[];
  readonly targetHalfWidths: readonly number[];
}

const LaneActor: React.FC<LaneActorProps> = memo(function LaneActor({
  index,
  lenSv,
  targetSv,
  bandSv,
  alignedSv,
  activeLaneSv,
  lockProgressSv,
  goldenLaneSv,
  clampedLaneSv,
  driftLaneASv,
  driftLaneBSv,
  tutorialStepSv,
  coachPhaseSv,
  palette,
  targetColor,
  weightDeep,
  reducedMotion,
  fonts,
  bobHalfWidths,
  targetHalfWidths,
}) {
    const x = LANE_X[index]!;
    const bobW = 48;
    const bobH = 37;

    const checkmarkPath = useMemo(() => buildOriginCheckmarkPath(), []);
    const downArrowPath = useMemo(() => buildOriginDirectionArrowPath(true), []);
    const upArrowPath = useMemo(() => buildOriginDirectionArrowPath(false), []);

    // Target zone geometry derived on UI thread
    const zoneTop = useDerivedValue(() => {
      const ty = bobY(targetSv.value);
      const half = bandSv.value * BOB_Y_SCALE;
      return Math.max(70, ty - half);
    });
    const zoneHeight = useDerivedValue(() => {
      const ty = bobY(targetSv.value);
      const half = bandSv.value * BOB_Y_SCALE;
      const top = Math.max(70, ty - half);
      const bottom = Math.min(428, ty + half);
      return Math.max(2, bottom - top);
    });
    const zoneFillOpacity = useDerivedValue(() => (alignedSv.value === 1 ? 0.34 : 0.19));
    const zoneStrokeWidth = useDerivedValue(() => (alignedSv.value === 1 ? 2 : 1));
    const centerLineP1 = useDerivedValue(() => vec(x - 34, bobY(targetSv.value)));
    const centerLineP2 = useDerivedValue(() => vec(x + 34, bobY(targetSv.value)));

    // Golden bullseye zone (Gates 5+)
    const goldenOpacity = useDerivedValue(() =>
      goldenLaneSv.value === index && tutorialStepSv.value < 0 ? 1 : 0,
    );
    const goldenTop = useDerivedValue(() => {
      const ty = bobY(targetSv.value);
      const half = Math.max(4, bandSv.value * GOLDEN_PIN_FRACTION) * BOB_Y_SCALE;
      return Math.max(72, ty - half);
    });
    const goldenHeight = useDerivedValue(() => {
      const ty = bobY(targetSv.value);
      const half = Math.max(4, bandSv.value * GOLDEN_PIN_FRACTION) * BOB_Y_SCALE;
      return Math.max(4, Math.min(426, ty + half) - Math.max(72, ty - half));
    });

    // Drifting gate side-rail indicators (Gates 12+)
    const driftRailOpacity = useDerivedValue(() =>
      (driftLaneASv.value === index || driftLaneBSv.value === index) && tutorialStepSv.value < 0
        ? 0.85
        : 0,
    );
    const driftLeftP1 = useDerivedValue(() => vec(x - 42, Math.max(70, zoneTop.value - 8)));
    const driftLeftP2 = useDerivedValue(() =>
      vec(x - 42, Math.min(428, zoneTop.value + zoneHeight.value + 8)),
    );
    const driftRightP1 = useDerivedValue(() => vec(x + 42, Math.max(70, zoneTop.value - 8)));
    const driftRightP2 = useDerivedValue(() =>
      vec(x + 42, Math.min(428, zoneTop.value + zoneHeight.value + 8)),
    );

    // Direction arrow visibility & position
    const downArrowOpacity = useDerivedValue(() =>
      alignedSv.value === 0 && targetSv.value - lenSv.value > 0 ? 1 : 0,
    );
    const upArrowOpacity = useDerivedValue(() =>
      alignedSv.value === 0 && targetSv.value - lenSv.value <= 0 ? 1 : 0,
    );
    const arrowTransform = useDerivedValue(() => {
      const ty = bobY(targetSv.value);
      const half = bandSv.value * BOB_Y_SCALE;
      const diff = targetSv.value - lenSv.value;
      const ay = clamp(ty + (diff > 0 ? half + 11 : -half - 11), 85, 418);
      return [{ translateX: x }, { translateY: ay }];
    });

    // Target numeral
    const targetText = useDerivedValue(() => String(Math.round(targetSv.value)));
    const targetTextX = useDerivedValue(() => {
      const rounded = Math.max(0, Math.min(200, Math.round(targetSv.value)));
      return x + 26 - (targetHalfWidths[rounded] ?? 7);
    });
    const targetTextY = useDerivedValue(() => {
      const ty = bobY(targetSv.value);
      const half = bandSv.value * BOB_Y_SCALE;
      return clamp(ty - half - 6, 82, 422);
    });

    // Rope endpoints & animated braid phase
    const ropeShadowEnd = useDerivedValue(() => vec(x + 2, bobY(lenSv.value) - 16));
    const ropeEnd = useDerivedValue(() => vec(x, bobY(lenSv.value) - 18));
    const ropeFiberEnd = useDerivedValue(() => vec(x - 0.8, bobY(lenSv.value) - 18.8));
    const ropeBraidEnd = useDerivedValue(() => vec(x + 0.8, bobY(lenSv.value) - 18));
    const ropePhase = useDerivedValue(() => lenSv.value);

    // Bob transform & rings
    const bobTransform = useDerivedValue(() => [{ translateY: bobY(lenSv.value) }]);
    const activeRingOpacity = useDerivedValue(() =>
      activeLaneSv.value === index && alignedSv.value === 0 ? 1 : 0,
    );
    const alignedRingOpacity = useDerivedValue(() => (alignedSv.value === 1 ? 1 : 0));
    const alignedRingWidth = useDerivedValue(() => 2 + lockProgressSv.value * 2.6);
    const clampedWeightOpacity = useDerivedValue(() =>
      clampedLaneSv.value === index && tutorialStepSv.value < 0 ? 1 : 0,
    );
    const checkOpacity = useDerivedValue(() => (alignedSv.value === 1 ? 1 : 0));

    // Step 0 tutorial ghost pulse ring on Lane A
    const coachRingOpacity = useDerivedValue(() =>
      index === 0 && tutorialStepSv.value === 0
        ? 0.45 + 0.5 * Math.sin(coachPhaseSv.value * Math.PI * 2)
        : 0,
    );

    const bobLabelText = useDerivedValue(() => String(Math.round(lenSv.value)));
    const bobLabelX = useDerivedValue(() => {
      const rounded = Math.max(0, Math.min(200, Math.round(lenSv.value)));
      return x - (bobHalfWidths[rounded] ?? 10);
    });
    const bobLabelY = useDerivedValue(() => (alignedSv.value === 1 ? 0 : 4));

    return (
      <Group>
        {/* Target slot fill + border + dashed centerline */}
        <RoundedRect
          x={x - 39}
          y={zoneTop}
          width={78}
          height={zoneHeight}
          r={6}
          color={targetColor}
          opacity={zoneFillOpacity}
        />
        <RoundedRect
          x={x - 39}
          y={zoneTop}
          width={78}
          height={zoneHeight}
          r={6}
          color={targetColor}
          style="stroke"
          strokeWidth={zoneStrokeWidth}
        />
        <Line p1={centerLineP1} p2={centerLineP2} color={targetColor} strokeWidth={1}>
          <DashPathEffect intervals={TARGET_DASH} />
        </Line>

        {/* Golden inner bullseye (Gates 5+) */}
        <Group opacity={goldenOpacity}>
          <RoundedRect
            x={x - 35}
            y={goldenTop}
            width={70}
            height={goldenHeight}
            r={4}
            color={GOLD_COLOR}
            opacity={0.34}
          />
          <RoundedRect
            x={x - 35}
            y={goldenTop}
            width={70}
            height={goldenHeight}
            r={4}
            color={GOLD_COLOR}
            style="stroke"
            strokeWidth={1.6}
          />
        </Group>

        {/* Drifting lane rails (Gates 12+) */}
        <Group opacity={driftRailOpacity}>
          <Line p1={driftLeftP1} p2={driftLeftP2} color={palette.accent} strokeWidth={1.5}>
            <DashPathEffect intervals={[3, 4]} />
          </Line>
          <Line p1={driftRightP1} p2={driftRightP2} color={palette.accent} strokeWidth={1.5}>
            <DashPathEffect intervals={[3, 4]} />
          </Line>
        </Group>

        {/* Directional cue arrows (color-independent) */}
        <Group transform={arrowTransform}>
          <Path
            path={downArrowPath}
            color={targetColor}
            style="stroke"
            strokeWidth={1.8}
            strokeCap="round"
            strokeJoin="round"
            opacity={downArrowOpacity}
          />
          <Path
            path={upArrowPath}
            color={targetColor}
            style="stroke"
            strokeWidth={1.8}
            strokeCap="round"
            strokeJoin="round"
            opacity={upArrowOpacity}
          />
        </Group>

        {/* Target numeric marker */}
        {fonts.targetValue && (
          <SkText
            x={targetTextX}
            y={targetTextY}
            text={targetText}
            font={fonts.targetValue}
            color={palette.ink}
          />
        )}

        {/* Vertical braided rope (GPU-animated dash phase) */}
        <Line
          p1={vec(x + 2, 56)}
          p2={ropeShadowEnd}
          color="rgba(0,0,0,0.09)"
          strokeWidth={6.5}
          strokeCap="round"
        />
        <Line
          p1={vec(x, 54)}
          p2={ropeEnd}
          color={palette.rope}
          strokeWidth={5}
          strokeCap="round"
        />
        <Line
          p1={vec(x - 0.8, 53.2)}
          p2={ropeFiberEnd}
          color={palette.fiber}
          strokeWidth={1.4}
          strokeCap="round"
        >
          <DashPathEffect intervals={ROPE_DASH} phase={ropePhase} />
        </Line>
        <Line
          p1={vec(x + 0.8, 54)}
          p2={ropeBraidEnd}
          color={palette.fiber}
          strokeWidth={1.1}
          opacity={0.45}
        >
          <DashPathEffect intervals={ROPE_BRAID_DASH} phase={ropePhase} />
        </Line>

        {/* GPU-translated weight (bob) */}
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
          <RoundedRect
            x={x - bobW / 2 + 5}
            y={bobH / 2 - 6}
            width={bobW - 10}
            height={2}
            r={1}
            color="rgba(0,0,0,0.12)"
          />
          <Circle cx={x} cy={-bobH / 2 + 1} r={3} color={palette.metal[2]} />
          <Circle
            cx={x}
            cy={-bobH / 2 + 1}
            r={3}
            color={palette.metal[0]}
            style="stroke"
            strokeWidth={1}
          />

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
          <RoundedRect
            x={x - bobW / 2 - 3}
            y={-bobH / 2 - 3}
            width={bobW + 6}
            height={bobH + 6}
            r={12}
            color={targetColor}
            style="stroke"
            strokeWidth={alignedRingWidth}
            opacity={alignedRingOpacity}
          />
          {/* Clamped weight collar */}
          <RoundedRect
            x={x - bobW / 2 - 5}
            y={-bobH / 2 - 5}
            width={bobW + 10}
            height={bobH + 10}
            r={13}
            color={CLAMP_COLOR}
            style="stroke"
            strokeWidth={2}
            opacity={clampedWeightOpacity}
          >
            <DashPathEffect intervals={[5, 4]} />
          </RoundedRect>
          {/* Tutorial Step 0 highlight pulse on weight A */}
          <RoundedRect
            x={x - bobW / 2 - 6}
            y={-bobH / 2 - 6}
            width={bobW + 12}
            height={bobH + 12}
            r={14}
            color={palette.accent}
            style="stroke"
            strokeWidth={2.4}
            opacity={coachRingOpacity}
          />

          {fonts.weightValue && (
            <SkText
              x={bobLabelX}
              y={bobLabelY}
              text={bobLabelText}
              font={fonts.weightValue}
              color={palette.bobLabel}
            />
          )}

          <Group transform={[{ translateX: x }]}>
            <Path
              path={checkmarkPath}
              color={palette.bobLabel}
              style="stroke"
              strokeWidth={1.9}
              strokeCap="round"
              strokeJoin="round"
              opacity={checkOpacity}
            />
          </Group>
        </Group>

        {/* Lane label A / B / C */}
        {fonts.laneLabel && (
          <SkText
            x={measureCenteredX(fonts.laneLabel, LANE_LABELS[index]!, x)}
            y={28}
            text={LANE_LABELS[index]!}
            font={fonts.laneLabel}
            color={palette.muted}
          />
        )}
      </Group>
    );
  });

interface TransferStripProps {
  readonly index: 0 | 1;
  readonly palette: ThemePalette;
  readonly fonts: BoardFonts;
  readonly activePairSv: SharedValue<number>;
  readonly pairDragOffsetSv: SharedValue<number>;
  readonly tutorialStepSv: SharedValue<number>;
  readonly coachPhaseSv: SharedValue<number>;
}

const TransferStrip: React.FC<TransferStripProps> = memo(function TransferStrip({
  index,
  palette,
  fonts,
  activePairSv,
  pairDragOffsetSv,
  tutorialStepSv,
  coachPhaseSv,
}) {
    const sx = 20 + index * 164;
    const label = index === 0 ? 'A ↔ B' : 'B ↔ C';

    const thumbCx = useDerivedValue(() => {
      const dx =
        activePairSv.value === index ? clamp(pairDragOffsetSv.value, -47, 47) : 0;
      return sx + 78 + dx;
    });
    const activeBorderOpacity = useDerivedValue(() => (activePairSv.value === index ? 1 : 0));

    // Tutorial Step 1 animated B <-> C strip cue
    const coachStripOpacity = useDerivedValue(() =>
      index === 1 && tutorialStepSv.value === 1
        ? 0.55 + 0.45 * Math.sin(coachPhaseSv.value * Math.PI * 2)
        : 0,
    );
    const coachThumbCx = useDerivedValue(() => {
      const t = 0.5 - 0.5 * Math.cos(coachPhaseSv.value * Math.PI * 2);
      return sx + 78 + (t * 2 - 1) * 32;
    });

    return (
      <Group>
        <RoundedRect x={sx} y={452} width={156} height={45} r={10} color={palette.paper} />
        <RoundedRect
          x={sx}
          y={452}
          width={156}
          height={45}
          r={10}
          color={palette.line}
          style="stroke"
          strokeWidth={1}
        />
        <RoundedRect
          x={sx}
          y={452}
          width={156}
          height={45}
          r={10}
          color={palette.accent}
          style="stroke"
          strokeWidth={2.2}
          opacity={coachStripOpacity}
        />
        <RoundedRect
          x={sx}
          y={452}
          width={156}
          height={45}
          r={10}
          color={palette.accent}
          style="stroke"
          strokeWidth={1.8}
          opacity={activeBorderOpacity}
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
        <Circle cx={coachThumbCx} cy={482} r={11} color={palette.accent} opacity={coachStripOpacity} />
        <Circle cx={thumbCx} cy={482} r={8} color={palette.metal[1]} />
        <Circle
          cx={thumbCx}
          cy={482}
          r={8}
          color={palette.metal[0]}
          style="stroke"
          strokeWidth={1.2}
        />
      </Group>
    );
  });

export const BoardCanvas: React.FC<BoardCanvasProps> = memo(function BoardCanvas({
  shared,
  viewport,
  themeId,
  highContrast,
  reducedMotion,
  stripsEnabled,
  isTutorial,
  flash,
  particles,
}) {
    const palette = getPalette(themeId);
    const fonts = useMemo(() => createBoardFonts(), []);
    const bobHalfWidths = useMemo(() => buildHalfWidthLookup(fonts.weightValue), [fonts.weightValue]);
    const targetHalfWidths = useMemo(
      () => buildHalfWidthLookup(fonts.targetValue),
      [fonts.targetValue],
    );
    const backdropDots = useMemo(() => buildBackdropDotsPath(BOARD_WIDTH, BOARD_HEIGHT), []);
    const rulerTicks = useMemo(() => buildRulerTicksPath(), []);

    const targetColor = highContrast ? palette.targetHighContrast : palette.target;
    const weightDeep = highContrast ? palette.weightDeepHighContrast : palette.weight[2];

    const coachPhase = useSharedValue(0);
    useEffect(() => {
      if (isTutorial && !reducedMotion) {
        coachPhase.value = 0;
        coachPhase.value = withRepeat(
          withTiming(1, { duration: 1350, easing: Easing.inOut(Easing.ease) }),
          -1,
          false,
        );
      } else {
        cancelAnimation(coachPhase);
        coachPhase.value = 0.5;
      }
      return () => {
        cancelAnimation(coachPhase);
      };
    }, [isTutorial, reducedMotion, coachPhase]);

    const horizPhase = useDerivedValue(() => shared.len0.value - shared.len2.value);
    const overdriveOpacity = useDerivedValue(() => (shared.overdrive.value === 1 ? 0.36 : 0));
    const lockBarOpacity = useDerivedValue(() => (shared.lockProgress.value > 0.01 ? 1 : 0));
    const lockBarWidth = useDerivedValue(() => Math.max(0, 320 * shared.lockProgress.value));

    // Step 0 animated ghost dot gliding down Lane A
    const step0GhostOpacity = useDerivedValue(() =>
      shared.tutorialStep.value === 0 ? 0.78 * (1 - coachPhase.value * 0.45) : 0,
    );
    const step0GhostY = useDerivedValue(() => {
      const startY = bobY(shared.len0.value) + 22;
      const endY = bobY(shared.target0.value);
      return startY + (endY - startY) * coachPhase.value;
    });

    const lenSvs = [shared.len0, shared.len1, shared.len2] as const;
    const targetSvs = [shared.target0, shared.target1, shared.target2] as const;
    const alignedSvs = [shared.aligned0, shared.aligned1, shared.aligned2] as const;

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

          {/* Precision ruler ticks */}
          <Path
            path={rulerTicks}
            color={palette.muted}
            style="stroke"
            strokeWidth={0.65}
            opacity={0.78}
          />

          {/* Three GPU-animated lane actors */}
          {([0, 1, 2] as const).map((i) => (
            <LaneActor
              key={`actor-${i}`}
              index={i}
              lenSv={lenSvs[i]}
              targetSv={targetSvs[i]}
              bandSv={shared.band}
              alignedSv={alignedSvs[i]}
              activeLaneSv={shared.activeLane}
              lockProgressSv={shared.lockProgress}
              goldenLaneSv={shared.goldenLane}
              clampedLaneSv={shared.clampedLane}
              driftLaneASv={shared.driftLaneA}
              driftLaneBSv={shared.driftLaneB}
              tutorialStepSv={shared.tutorialStep}
              coachPhaseSv={coachPhase}
              palette={palette}
              targetColor={targetColor}
              weightDeep={weightDeep}
              reducedMotion={reducedMotion}
              fonts={fonts}
              bobHalfWidths={bobHalfWidths}
              targetHalfWidths={targetHalfWidths}
            />
          ))}

          {/* Tutorial Step 0 ghost drag indicator in Lane A */}
          <Group opacity={step0GhostOpacity}>
            <Circle cx={LANE_X[0]} cy={step0GhostY} r={12} color={palette.accent} opacity={0.28} />
            <Circle
              cx={LANE_X[0]}
              cy={step0GhostY}
              r={8}
              color={palette.accent}
              style="stroke"
              strokeWidth={2}
            />
          </Group>

          {/* Top machined metal beam + lock-in progress bar + overdrive halo + pulleys */}
          <RoundedRect x={19} y={35} width={322} height={29} r={9} color={palette.metal[2]} />
          <RoundedRect x={20} y={35} width={320} height={23} r={8}>
            <LinearGradient
              start={vec(0, 35)}
              end={vec(0, 58)}
              colors={[palette.metal[0], palette.metal[1]]}
            />
          </RoundedRect>
          <RoundedRect
            x={20}
            y={59}
            width={lockBarWidth}
            height={4}
            r={2}
            color={palette.accent}
            opacity={lockBarOpacity}
          />
          <Line
            p1={vec(67, 45)}
            p2={vec(293, 45)}
            color={palette.accent}
            strokeWidth={11}
            strokeCap="round"
            opacity={overdriveOpacity}
          />
          <Line
            p1={vec(67, 47)}
            p2={vec(293, 47)}
            color="rgba(0,0,0,0.09)"
            strokeWidth={6.5}
            strokeCap="round"
          />
          <Line
            p1={vec(67, 45)}
            p2={vec(293, 45)}
            color={palette.rope}
            strokeWidth={5}
            strokeCap="round"
          />
          <Line
            p1={vec(66.2, 44.2)}
            p2={vec(292.2, 44.2)}
            color={palette.fiber}
            strokeWidth={1.4}
            strokeCap="round"
          >
            <DashPathEffect intervals={ROPE_DASH} phase={horizPhase} />
          </Line>

          {([0, 1, 2] as const).map((i) => (
            <PulleyWheel
              key={`pulley-${i}`}
              laneIndex={i}
              cx={LANE_X[i]!}
              cy={54}
              radius={18}
              lenSv={lenSvs[i]}
              clampedLaneSv={shared.clampedLane}
              tutorialStepSv={shared.tutorialStep}
              reducedMotionSv={shared.reducedMotion}
              angleOffset={100}
              angleFactor={0.12}
              palette={palette}
              reducedMotion={reducedMotion}
            />
          ))}

          {/* Horizontal rope transfer strips (always visible during interactive tutorial) */}
          {stripsEnabled ? (
            ([0, 1] as const).map((i) => (
              <TransferStrip
                key={`strip-${i}`}
                index={i}
                palette={palette}
                fonts={fonts}
                activePairSv={shared.activePair}
                pairDragOffsetSv={shared.pairDragOffset}
                tutorialStepSv={shared.tutorialStep}
                coachPhaseSv={coachPhase}
              />
            ))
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
          {particles.map((p, idx) => (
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
          {flash && (
            <Group>
              <RoundedRect x={86} y={5} width={188} height={24} r={12} color={palette.paper} />
              <RoundedRect
                x={86}
                y={5}
                width={188}
                height={24}
                r={12}
                color={palette.line}
                style="stroke"
                strokeWidth={1}
              />
              {fonts.flashLabel && (
                <SkText
                  x={measureCenteredX(fonts.flashLabel, flash.text, 180)}
                  y={21}
                  text={flash.text}
                  font={fonts.flashLabel}
                  color={flash.good ? palette.accent : palette.miss}
                />
              )}
            </Group>
          )}
        </Group>
      </Canvas>
    );
  });
