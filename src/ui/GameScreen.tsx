import React, { memo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  TUTORIAL_HINTS,
  clamp,
  formatDuration,
  type LaneIndex,
  type PairIndex,
  type RopeLengths,
  type RunState,
} from '../engine';
import type { BoardSharedValues, Particle } from '../runtime';
import { SPACING, TYPE, type ThemeId, type ThemePalette } from '../theme';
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
  readonly onRopeTickAudio: () => void;
  readonly onLaneAligned: (lane: LaneIndex, lengths: RopeLengths) => void;
  readonly onCommitLengths: (lengths: RopeLengths) => void;
  readonly onMovePair: (pairIndex: PairIndex, delta: number) => void;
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
  onRopeTickAudio,
  onLaneAligned,
  onCommitLengths,
  onMovePair,
}) {
    const insets = useSafeAreaInsets();
    const isTutorial = state.status === 'tutorial' || state.status === 'lessonDone';
    const isInteractive = state.status === 'playing' || state.status === 'tutorial';

    const fraction = isTutorial
      ? 1
      : clamp(state.gate.timer / Math.max(0.001, state.gate.period), 0, 1);
    const isLowTime = !isTutorial && fraction < 0.25;

    const timerFillStyle = useAnimatedStyle(() => {
      const pct = isTutorial ? 1 : Math.max(0, Math.min(1, shared.timerFraction.value));
      return {
        width: `${pct * 100}%`,
        backgroundColor: !isTutorial && pct < 0.25 ? palette.warn : palette.accent,
      };
    }, [isTutorial, palette.warn, palette.accent, shared.timerFraction]);

    const displayBest = Math.max(state.score, bestScore);
    const modeHeading = isTutorial ? 'LESSON' : state.mode.toUpperCase();
    const rightLabel = isTutorial || state.mode === 'practice' ? 'CLEARS' : 'LIVES';

    const livesDisplay = isTutorial
      ? `${state.tutorialStep}/3`
      : state.mode === 'practice'
        ? String(state.clears)
        : `${'●'.repeat(Math.max(0, state.lives))}${'○'.repeat(Math.max(0, 3 - state.lives))}`;

    const livesA11y = isTutorial
      ? `Lesson progress ${state.tutorialStep} of 3`
      : state.mode === 'practice'
        ? `${state.clears} clears`
        : `${state.lives} of 3 lives remaining`;

    const gateLabel = isTutorial
      ? `Lesson ${Math.min(3, state.tutorialStep + 1)}`
      : `Gate ${String(state.gate.number).padStart(2, '0')}`;

    const secondsText = isTutorial
      ? 'Untimed'
      : `${Math.max(0, state.gate.timer).toFixed(1)}s`;

    const hintText = isTutorial
      ? TUTORIAL_HINTS[Math.min(2, state.tutorialStep)] ?? TUTORIAL_HINTS[2]
      : state.flash
        ? state.flash.text
        : 'Drag any lane vertically · align all three';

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
                  !isTutorial && state.mode !== 'practice' && styles.livesDots,
                  { color: palette.ink },
                ]}
              >
                {livesDisplay}
              </Text>
            </View>
          </View>

          <View style={styles.clockRow}>
            <Text style={[TYPE.caption, styles.tabular, { color: palette.muted }]}>
              {gateLabel}
            </Text>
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
          />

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
            <Text style={[TYPE.caption, styles.tabular, { color: palette.muted }]}>
              Combo ×{state.combo}
            </Text>
            <Text style={[TYPE.caption, styles.tabular, { color: palette.muted }]}>
              {formatDuration(state.elapsed)}
            </Text>
          </View>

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
  clockRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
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
    minWidth: 42,
    textAlign: 'right',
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
  bold: {
    fontWeight: '700',
  },
  hint: {
    textAlign: 'center',
    minHeight: 18,
  },
});
