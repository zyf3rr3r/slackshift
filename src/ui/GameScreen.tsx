import React, { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  LANE_LABELS,
  TUTORIAL_STEPS,
  clamp,
  formatDuration,
  type LaneIndex,
  type PairIndex,
  type RopeLengths,
  type RunState,
} from '../engine';
import type { BoardSharedValues, Particle } from '../runtime';
import { RADII, SPACING, TYPE, type ThemeId, type ThemePalette } from '../theme';
import { CraftButton } from './Button';
import { InteractiveBoard } from './InteractiveBoard';

export interface GameScreenProps {
  readonly palette: ThemePalette;
  readonly themeId: ThemeId;
  readonly state: RunState;
  readonly shared: BoardSharedValues;
  readonly bestScore: number;
  readonly stripsEnabled: boolean;
  readonly stepButtonsEnabled: boolean;
  readonly highContrast: boolean;
  readonly reducedMotion: boolean;
  readonly particles: readonly Particle[];
  readonly cancelToken: number;
  readonly onGoHome: () => void;
  readonly onPause: () => void;
  readonly onSkipTutorial?: () => void;
  readonly onRopeTickAudio: () => void;
  readonly onLaneAligned: (lane: LaneIndex, lengths: RopeLengths) => void;
  readonly onCommitLengths: (lengths: RopeLengths) => void;
  readonly onMovePair: (pairIndex: PairIndex, delta: number) => void;
  readonly onClampedBlocked?: (lane: LaneIndex) => void;
  readonly onTutorialProgress?: (lengths: RopeLengths) => void;
}

function getTwistBadge(state: RunState): { label: string; colorKey: 'accent' | 'warn' } | null {
  if (state.status !== 'playing') return null;
  if (state.gate.twist === 'golden' && state.gate.goldenLane !== null) {
    return {
      label: `GOLD ${LANE_LABELS[state.gate.goldenLane]}`,
      colorKey: 'accent',
    };
  }
  if (state.gate.twist === 'clamped' && state.gate.clampedLane !== null) {
    return {
      label: `CLAMPED ${LANE_LABELS[state.gate.clampedLane]}`,
      colorKey: 'warn',
    };
  }
  if (state.gate.twist === 'drifting') {
    return {
      label: 'DRIFTING',
      colorKey: 'accent',
    };
  }
  return null;
}

export const GameScreen: React.FC<GameScreenProps> = memo(function GameScreen({
  palette,
  themeId,
  state,
  shared,
  bestScore,
  stripsEnabled,
  stepButtonsEnabled,
  highContrast,
  reducedMotion,
  particles,
  cancelToken,
  onGoHome,
  onPause,
  onSkipTutorial,
  onRopeTickAudio,
  onLaneAligned,
  onCommitLengths,
  onMovePair,
  onClampedBlocked,
  onTutorialProgress,
}) {
    const insets = useSafeAreaInsets();
    const isTutorial = state.status === 'tutorial' || state.status === 'lessonDone';
    const isInteractive = state.status === 'playing' || state.status === 'tutorial';
    const isTimedTutorial = isTutorial && state.tutorialStep >= 3;

    const fraction =
      isTutorial && !isTimedTutorial
        ? 1
        : clamp(state.gate.timer / Math.max(0.001, state.gate.period), 0, 1);
    const isLowTime = (!isTutorial || isTimedTutorial) && fraction < 0.25;

    const timerFillStyle = useAnimatedStyle(() => {
      const untimed = shared.tutorialStep.value >= 0 && shared.tutorialStep.value < 3;
      const pct = untimed ? 1 : Math.max(0, Math.min(1, shared.timerFraction.value));
      return {
        width: `${pct * 100}%`,
        backgroundColor: !untimed && pct < 0.25 ? palette.warn : palette.accent,
      };
    }, [palette.warn, palette.accent, shared.timerFraction, shared.tutorialStep]);

    const displayBest = Math.max(state.score, bestScore);
    const modeHeading = isTutorial ? 'LESSON' : 'SCORE';
    const rightLabel = isTutorial ? 'STEP' : 'LIVES';

    const livesDisplay = isTutorial
      ? `${Math.min(4, state.tutorialStep + 1)}/4`
      : `${'●'.repeat(Math.max(0, state.lives))}${'○'.repeat(Math.max(0, 3 - state.lives))}`;

    const livesA11y = isTutorial
      ? `Lesson step ${Math.min(4, state.tutorialStep + 1)} of 4`
      : `${state.lives} of 3 lives remaining`;

    const gateLabel = isTutorial
      ? isTimedTutorial
        ? 'Timed try'
        : 'Untimed'
      : `Gate ${String(state.gate.number).padStart(2, '0')}`;

    const secondsText =
      isTutorial && !isTimedTutorial
        ? 'Practice'
        : `${Math.max(0, state.gate.timer).toFixed(1)}s`;

    const twistBadge = getTwistBadge(state);
    const activeTutorialStep = TUTORIAL_STEPS[Math.min(3, Math.max(0, state.tutorialStep))]!;

    const hintText = isTutorial
      ? ''
      : state.flash
        ? state.flash.text
        : state.gate.clampedLane !== null
          ? `Lane ${LANE_LABELS[state.gate.clampedLane]} is clamped — drag another lane or strip`
          : state.gate.goldenLane !== null
            ? `Hit the gold center on ${LANE_LABELS[state.gate.goldenLane]} for 2× points & +1 life`
            : state.gate.drift
              ? 'Track the drifting targets and hold green to lock'
              : 'Align all three weights and hold briefly to snap-clear';

    return (
      <View
        testID="game-screen"
        style={[
          styles.root,
          {
            backgroundColor: palette.bg,
            paddingTop: Math.max(SPACING.sm, insets.top + 4),
            paddingBottom: Math.max(SPACING.sm, insets.bottom + 4),
            paddingLeft: Math.max(14, insets.left + 10),
            paddingRight: Math.max(14, insets.right + 10),
          },
        ]}
      >
        <View style={styles.inner}>
          <View style={styles.topBar}>
            <CraftButton
              testID="game-home-btn"
              label="← Home"
              variant="quiet"
              compact
              palette={palette}
              reducedMotion={reducedMotion}
              onPress={onGoHome}
              accessibilityLabel="Return home"
            />
            <Text style={[TYPE.wordmark, { color: palette.ink }]}>slackshift.</Text>
            <CraftButton
              testID="game-pause-btn"
              label="II Pause"
              variant="quiet"
              compact
              palette={palette}
              reducedMotion={reducedMotion}
              onPress={onPause}
              accessibilityLabel="Pause game"
            />
          </View>

          <View style={styles.hud}>
            <View style={styles.hudSide}>
              <Text style={[TYPE.hudLabel, { color: palette.muted }]}>BEST</Text>
              <Text
                testID="hud-best"
                style={[TYPE.hudValue, styles.tabular, { color: palette.ink }]}
              >
                {displayBest.toLocaleString()}
              </Text>
            </View>

            <View style={styles.hudCenter}>
              <Text style={[TYPE.hudLabel, { color: palette.muted }]}>{modeHeading}</Text>
              <Text
                testID="hud-score"
                style={[TYPE.scoreBig, styles.tabular, { color: palette.ink }]}
              >
                {state.score.toLocaleString()}
              </Text>
            </View>

            <View style={styles.hudSide} accessible accessibilityLabel={livesA11y}>
              <Text style={[TYPE.hudLabel, { color: palette.muted }]}>{rightLabel}</Text>
              <Text
                testID="hud-lives"
                style={[
                  TYPE.hudValue,
                  styles.tabular,
                  !isTutorial && styles.livesDots,
                  { color: palette.ink },
                ]}
              >
                {livesDisplay}
              </Text>
            </View>
          </View>

          {isTutorial ? (
            <View
              testID="tutorial-guide-card"
              style={[
                styles.tutorialCard,
                { backgroundColor: palette.paper, borderColor: palette.accent },
              ]}
            >
              <View style={styles.tutorialCopy}>
                <Text style={[TYPE.hudLabel, { color: palette.accent }]}>
                  STEP {Math.min(4, state.tutorialStep + 1)} OF 4
                </Text>
                <Text style={[TYPE.button, { color: palette.ink }]}>
                  {activeTutorialStep.title}
                </Text>
                <Text style={[TYPE.caption, { color: palette.muted }]}>
                  {activeTutorialStep.body}
                </Text>
              </View>
              {onSkipTutorial ? (
                <CraftButton
                  testID="tutorial-skip-btn"
                  label="Skip"
                  variant="quiet"
                  compact
                  palette={palette}
                  reducedMotion={reducedMotion}
                  onPress={onSkipTutorial}
                  accessibilityLabel="Skip tutorial and start run"
                />
              ) : null}
            </View>
          ) : null}

          <View style={styles.clockRow}>
            <Text style={[TYPE.caption, styles.tabular, { color: palette.muted }]}>
              {gateLabel}
            </Text>
            {twistBadge ? (
              <View
                style={[
                  styles.twistPill,
                  {
                    backgroundColor: palette.paper,
                    borderColor:
                      twistBadge.colorKey === 'warn' ? palette.warn : palette.accent,
                  },
                ]}
              >
                <Text
                  style={[
                    TYPE.hudLabel,
                    {
                      color:
                        twistBadge.colorKey === 'warn' ? palette.warn : palette.accent,
                    },
                  ]}
                >
                  {twistBadge.label}
                </Text>
              </View>
            ) : null}
            <View
              accessible
              accessibilityRole="progressbar"
              accessibilityLabel="Time to gate"
              accessibilityValue={{ min: 0, max: 100, now: Math.round(fraction * 100) }}
              style={[styles.track, { backgroundColor: palette.line }]}
            >
              <Animated.View style={[styles.fill, timerFillStyle]} />
            </View>
            <Text
              style={[
                TYPE.caption,
                styles.tabular,
                styles.secondsLabel,
                { color: isLowTime ? palette.warn : palette.ink },
              ]}
            >
              {isLowTime ? `Low ${secondsText}` : secondsText}
            </Text>
          </View>

          <View style={styles.boardWrap}>
            <InteractiveBoard
              palette={palette}
              themeId={themeId}
              shared={shared}
              interactive={isInteractive}
              stripsEnabled={stripsEnabled}
              highContrast={highContrast}
              reducedMotion={reducedMotion}
              isTutorial={isTutorial}
              flash={state.flash}
              particles={particles}
              cancelToken={cancelToken}
              onRopeTickAudio={onRopeTickAudio}
              onLaneAligned={onLaneAligned}
              onCommitLengths={onCommitLengths}
              onClampedBlocked={onClampedBlocked}
              onTutorialProgress={onTutorialProgress}
            />

            {!isTutorial && state.twistBanner ? (
              <View
                pointerEvents="none"
                style={[
                  styles.twistBanner,
                  { backgroundColor: palette.paper, borderColor: palette.accent },
                ]}
              >
                <Text style={[TYPE.hudLabel, { color: palette.accent }]}>
                  {state.twistBanner.title}
                </Text>
                <Text style={[TYPE.caption, { color: palette.ink }]}>
                  {state.twistBanner.subtitle}
                </Text>
              </View>
            ) : null}
          </View>

          {stepButtonsEnabled ? (
            <View style={styles.stepRow}>
              <CraftButton
                testID="step-ab-minus"
                label="A↔B −"
                compact
                palette={palette}
                reducedMotion={reducedMotion}
                disabled={!isInteractive}
                onPress={() => onMovePair(0, -5)}
                accessibilityLabel="Transfer 5 units from A to B"
                style={styles.stepBtn}
              />
              <CraftButton
                testID="step-ab-plus"
                label="A↔B +"
                compact
                palette={palette}
                reducedMotion={reducedMotion}
                disabled={!isInteractive}
                onPress={() => onMovePair(0, 5)}
                accessibilityLabel="Transfer 5 units from B to A"
                style={styles.stepBtn}
              />
              <CraftButton
                testID="step-bc-minus"
                label="B↔C −"
                compact
                palette={palette}
                reducedMotion={reducedMotion}
                disabled={!isInteractive}
                onPress={() => onMovePair(1, -5)}
                accessibilityLabel="Transfer 5 units from B to C"
                style={styles.stepBtn}
              />
              <CraftButton
                testID="step-bc-plus"
                label="B↔C +"
                compact
                palette={palette}
                reducedMotion={reducedMotion}
                disabled={!isInteractive}
                onPress={() => onMovePair(1, 5)}
                accessibilityLabel="Transfer 5 units from C to B"
                style={styles.stepBtn}
              />
            </View>
          ) : null}

          <View style={styles.statusRow}>
            <Text style={[TYPE.caption, { color: palette.muted }]}>
              Shared rope{' '}
              <Text style={[styles.bold, { color: palette.ink }]}>300 / 300</Text>
            </Text>
            {state.overdrive ? (
              <View
                style={[
                  styles.overdrivePill,
                  { backgroundColor: palette.accent },
                ]}
              >
                <Text style={[TYPE.hudLabel, { color: palette.onAccent }]}>
                  OVERDRIVE ×2 · {state.combo} STREAK
                </Text>
              </View>
            ) : (
              <Text style={[TYPE.caption, styles.tabular, { color: palette.muted }]}>
                Combo ×{state.combo}
              </Text>
            )}
            <Text style={[TYPE.caption, styles.tabular, { color: palette.muted }]}>
              {formatDuration(state.elapsed)}
            </Text>
          </View>

          {hintText ? (
            <Text
              numberOfLines={2}
              style={[
                TYPE.caption,
                styles.hint,
                {
                  color:
                    !isTutorial && state.flash
                      ? state.flash.good
                        ? palette.accent
                        : palette.miss
                      : palette.muted,
                },
              ]}
            >
              {hintText}
            </Text>
          ) : null}
        </View>
      </View>
    );
  });

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  inner: {
    flex: 1,
    width: '100%',
    maxWidth: 520,
    alignSelf: 'center',
    gap: 7,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  hud: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  hudSide: {
    flex: 1,
    alignItems: 'center',
  },
  hudCenter: {
    flex: 1.4,
    alignItems: 'center',
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
  livesDots: {
    letterSpacing: 3,
  },
  tutorialCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1.5,
    borderRadius: RADII.md,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  tutorialCopy: {
    flex: 1,
    gap: 2,
  },
  clockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  twistPill: {
    borderWidth: 1,
    borderRadius: RADII.sm,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  track: {
    flex: 1,
    height: 7,
    borderRadius: 5,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: 5,
  },
  secondsLabel: {
    fontWeight: '700',
    minWidth: 48,
    textAlign: 'right',
  },
  boardWrap: {
    flex: 1,
    minHeight: 0,
    position: 'relative',
  },
  twistBanner: {
    position: 'absolute',
    top: 38,
    left: 16,
    right: 16,
    borderWidth: 1.5,
    borderRadius: RADII.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
    gap: 2,
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.16,
    shadowRadius: 8,
  },
  stepRow: {
    flexDirection: 'row',
    gap: 6,
  },
  stepBtn: {
    flex: 1,
    paddingHorizontal: 4,
  },
  statusRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  overdrivePill: {
    borderRadius: RADII.sm,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  bold: {
    fontWeight: '700',
  },
  hint: {
    textAlign: 'center',
    minHeight: 18,
  },
});
