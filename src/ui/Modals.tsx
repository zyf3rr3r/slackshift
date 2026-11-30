import React, { useState } from 'react';
import { Pressable, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { formatDuration, type Mode } from '../engine';
import { validateHandle, type LocalRecords, type UserSettings } from '../services';
import {
  RADII,
  THEME_LIST,
  TOUCH_TARGET_MIN,
  TYPE,
  type ThemeId,
  type ThemePalette,
} from '../theme';
import { CraftButton } from './Button';
import { ModalShell } from './ModalShell';

/* -------------------------------- Pause Modal -------------------------------- */
export interface PauseModalProps {
  readonly visible: boolean;
  readonly palette: ThemePalette;
  readonly isTutorial: boolean;
  readonly elapsed: number;
  readonly clears: number;
  readonly reducedMotion: boolean;
  readonly onResume: () => void;
  readonly onSkipTutorial?: () => void;
  readonly onOpenSettings: () => void;
  readonly onRestart: () => void;
  readonly onGoHome: () => void;
}

export const PauseModal: React.FC<PauseModalProps> = ({
  visible,
  palette,
  isTutorial,
  elapsed,
  clears,
  reducedMotion,
  onResume,
  onSkipTutorial,
  onOpenSettings,
  onRestart,
  onGoHome,
}) => (
  <ModalShell visible={visible} palette={palette} onRequestClose={onResume}>
    <Text style={[TYPE.eyebrow, { color: palette.muted }]}>PAUSED</Text>
    <Text style={[TYPE.modalTitle, { color: palette.ink }]}>Take your time.</Text>
    <Text style={[TYPE.body, { color: palette.muted }]}>
      {isTutorial
        ? 'Your first-try lesson is paused.'
        : `Active play ${formatDuration(elapsed)} · ${clears} clears`}
    </Text>
    <CraftButton
      testID="pause-resume-btn"
      label="Resume"
      variant="primary"
      palette={palette}
      reducedMotion={reducedMotion}
      onPress={onResume}
    />
    {isTutorial && onSkipTutorial ? (
      <CraftButton
        testID="pause-skip-tutorial-btn"
        label="Skip to run"
        palette={palette}
        reducedMotion={reducedMotion}
        onPress={onSkipTutorial}
      />
    ) : null}
    <CraftButton
      testID="pause-settings-btn"
      label="Settings"
      palette={palette}
      reducedMotion={reducedMotion}
      onPress={onOpenSettings}
    />
    <CraftButton
      testID="pause-restart-btn"
      label={isTutorial ? 'Restart lesson' : 'Restart run'}
      palette={palette}
      reducedMotion={reducedMotion}
      onPress={onRestart}
    />
    <CraftButton
      testID="pause-home-btn"
      label="Return home"
      palette={palette}
      reducedMotion={reducedMotion}
      onPress={onGoHome}
    />
  </ModalShell>
);

/* ------------------------------- Results Modal ------------------------------- */
export interface ResultsModalProps {
  readonly visible: boolean;
  readonly palette: ThemePalette;
  readonly mode: Mode;
  readonly score: number;
  readonly isNewBest: boolean;
  readonly bestScore: number;
  readonly clears: number;
  readonly misses: number;
  readonly elapsed: number;
  readonly reducedMotion: boolean;
  readonly globalSyncText?: string | null;
  readonly showGlobalNamePrompt?: boolean;
  readonly onSaveNameAndRecordGlobal?: (
    handle: string,
  ) => Promise<{ ok: boolean; error: string | null }>;
  readonly onKeepLocalOnly?: () => void;
  readonly canRevive?: boolean;
  readonly availableRevives?: number;
  readonly inviteCode?: string;
  readonly checkingRevives?: boolean;
  readonly reviveStatusText?: string | null;
  readonly configured?: boolean;
  readonly onReviveWithToken?: () => void;
  readonly onShareInvite?: () => void;
  readonly onCheckRevives?: () => void;
  readonly onRetry: () => void;
  readonly onOpenLeaderboard?: () => void;
  readonly onGoHome: () => void;
}

const ResultsContent: React.FC<Omit<ResultsModalProps, 'visible'>> = ({
  palette,
  mode,
  score,
  isNewBest,
  bestScore,
  clears,
  misses,
  elapsed,
  reducedMotion,
  globalSyncText,
  showGlobalNamePrompt = false,
  onSaveNameAndRecordGlobal,
  onKeepLocalOnly,
  canRevive = false,
  availableRevives = 0,
  inviteCode = '',
  checkingRevives = false,
  reviveStatusText,
  configured = true,
  onReviveWithToken,
  onShareInvite,
  onCheckRevives,
  onRetry,
  onOpenLeaderboard,
  onGoHome,
}) => {
  const accuracy = Math.round((100 * clears) / Math.max(1, clears + misses));
  const [draftName, setDraftName] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [savingName, setSavingName] = useState(false);

  const handleSubmitGlobalName = async () => {
    if (!onSaveNameAndRecordGlobal) return;
    const check = validateHandle(draftName);
    if (!check.ok) {
      setNameError(check.error);
      return;
    }
    setSavingName(true);
    setNameError(null);
    const res = await onSaveNameAndRecordGlobal(check.handle);
    setSavingName(false);
    if (!res.ok) {
      setNameError(res.error ?? 'Could not save name.');
    }
  };

  return (
    <>
      <Text style={[TYPE.eyebrow, { color: palette.muted }]}>
        {isNewBest ? 'NEW PERSONAL BEST' : 'RUN COMPLETE'}
      </Text>
      <Text testID="results-score" style={[TYPE.resultBig, styles.tabular, { color: palette.ink }]}>
        {score.toLocaleString()}
      </Text>
      <Text style={[TYPE.modalTitle, { color: palette.ink }]}>
        {clears} successful {clears === 1 ? 'delivery' : 'deliveries'}
      </Text>
      <Text style={[TYPE.body, { color: palette.muted }]}>
        {formatDuration(elapsed)} active · {misses} misses · Best {bestScore.toLocaleString()}
      </Text>
      <View style={[styles.statRow, { borderBottomColor: palette.line }]}>
        <Text style={[TYPE.body, { color: palette.muted }]}>Accuracy</Text>
        <Text style={[TYPE.body, styles.bold, styles.tabular, { color: palette.ink }]}>
          {accuracy}%
        </Text>
      </View>

      {showGlobalNamePrompt && onSaveNameAndRecordGlobal ? (
        <View
          testID="results-global-prompt"
          style={[
            styles.promptBox,
            { backgroundColor: palette.soft, borderColor: palette.accent },
          ]}
        >
          <Text style={[TYPE.button, { color: palette.ink }]}>Record on Global Standings?</Text>
          <Text style={[TYPE.caption, { color: palette.muted }]}>
            Enter an in-game name once to post this score and auto-record future high scores.
          </Text>
          <TextInput
            testID="results-name-input"
            value={draftName}
            onChangeText={(txt) => {
              setDraftName(txt);
              if (nameError) setNameError(null);
            }}
            placeholder="In-game name (3–16 chars)"
            placeholderTextColor={palette.muted}
            maxLength={16}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="done"
            onSubmitEditing={() => void handleSubmitGlobalName()}
            accessibilityLabel="In-game name for global standings"
            style={[
              styles.promptInput,
              TYPE.body,
              {
                color: palette.ink,
                backgroundColor: palette.paper,
                borderColor: palette.line,
              },
            ]}
          />
          {nameError ? (
            <Text style={[TYPE.caption, { color: palette.miss }]}>{nameError}</Text>
          ) : null}
          <CraftButton
            testID="results-save-global-btn"
            label={savingName ? 'Recording...' : 'Save name & record globally'}
            variant="primary"
            compact
            disabled={savingName}
            palette={palette}
            reducedMotion={reducedMotion}
            onPress={() => void handleSubmitGlobalName()}
          />
          {onKeepLocalOnly ? (
            <CraftButton
              testID="results-local-only-btn"
              label="Keep local only"
              variant="quiet"
              compact
              disabled={savingName}
              palette={palette}
              reducedMotion={reducedMotion}
              onPress={onKeepLocalOnly}
            />
          ) : null}
        </View>
      ) : globalSyncText ? (
        <Text style={[TYPE.caption, { color: palette.muted }]}>{globalSyncText}</Text>
      ) : null}

      {canRevive && availableRevives > 0 && onReviveWithToken ? (
        <CraftButton
          testID="results-revive-btn"
          label={`Revive run (+1 Life · ${availableRevives} left)`}
          variant="primary"
          palette={palette}
          reducedMotion={reducedMotion}
          onPress={onReviveWithToken}
        />
      ) : canRevive && configured && onShareInvite && onCheckRevives ? (
        <View
          testID="results-invite-revive-card"
          style={[
            styles.promptBox,
            { backgroundColor: palette.soft, borderColor: palette.line },
          ]}
        >
          <Text style={[TYPE.button, { color: palette.ink }]}>
            Continue with +1 Life{inviteCode ? ` · Code ${inviteCode}` : ''}
          </Text>
          <Text style={[TYPE.caption, { color: palette.muted }]}>
            When a friend installs SLACKSHIFT, clears 2 gates, and claims your code in-app, you
            both earn +1 Revive.
          </Text>
          <View style={styles.actionRow}>
            <CraftButton
              testID="results-share-invite-btn"
              label="Invite friend"
              compact
              disabled={checkingRevives}
              palette={palette}
              reducedMotion={reducedMotion}
              onPress={onShareInvite}
              style={styles.flex1}
            />
            <CraftButton
              testID="results-check-revives-btn"
              label={checkingRevives ? 'Checking...' : 'Check revives'}
              compact
              disabled={checkingRevives}
              palette={palette}
              reducedMotion={reducedMotion}
              onPress={onCheckRevives}
              style={styles.flex1}
            />
          </View>
          {reviveStatusText ? (
            <Text style={[TYPE.caption, { color: palette.muted }]}>{reviveStatusText}</Text>
          ) : null}
        </View>
      ) : null}

      <CraftButton
        testID="results-retry-btn"
        label="Try again"
        variant={showGlobalNamePrompt || (canRevive && availableRevives > 0) ? 'secondary' : 'primary'}
        palette={palette}
        reducedMotion={reducedMotion}
        onPress={onRetry}
      />
      {onOpenLeaderboard ? (
        <CraftButton
          testID="results-leaderboard-btn"
          label="Global standings"
          palette={palette}
          reducedMotion={reducedMotion}
          onPress={onOpenLeaderboard}
        />
      ) : null}
      <CraftButton
        testID="results-home-btn"
        label="Return home"
        palette={palette}
        reducedMotion={reducedMotion}
        onPress={onGoHome}
      />
    </>
  );
};

export const ResultsModal: React.FC<ResultsModalProps> = ({ visible, ...rest }) => (
  <ModalShell visible={visible} palette={rest.palette} onRequestClose={rest.onGoHome}>
    {visible ? <ResultsContent {...rest} /> : null}
  </ModalShell>
);

/* --------------------------- Lesson Complete Modal --------------------------- */
export interface LessonCompleteModalProps {
  readonly visible: boolean;
  readonly palette: ThemePalette;
  readonly reducedMotion: boolean;
  readonly onStartRun: () => void;
  readonly onGoHome: () => void;
}

export const LessonCompleteModal: React.FC<LessonCompleteModalProps> = ({
  visible,
  palette,
  reducedMotion,
  onStartRun,
  onGoHome,
}) => (
  <ModalShell visible={visible} palette={palette} onRequestClose={onGoHome}>
    <Text style={[TYPE.eyebrow, { color: palette.muted }]}>LESSON COMPLETE</Text>
    <Text style={[TYPE.modalTitle, { color: palette.ink }]}>Ready for the run.</Text>
    <Text style={[TYPE.body, { color: palette.muted }]}>
      Hold all three green to snap-clear fast for speed bonuses. Watch for Golden, Clamped, and
      Drifting pulley twists as you climb!
    </Text>
    <CraftButton
      testID="lesson-start-run-btn"
      label="Start run"
      variant="primary"
      palette={palette}
      reducedMotion={reducedMotion}
      onPress={onStartRun}
    />
    <CraftButton
      testID="lesson-home-btn"
      label="Home"
      palette={palette}
      reducedMotion={reducedMotion}
      onPress={onGoHome}
    />
  </ModalShell>
);

/* ------------------------------- Settings Modal ------------------------------ */
export interface SettingsModalProps {
  readonly visible: boolean;
  readonly palette: ThemePalette;
  readonly settings: UserSettings;
  readonly stepButtonsEnabled: boolean;
  readonly leaderboardOptIn: boolean;
  readonly storageError: string | null;
  readonly onToggleSetting: (
    key: 'sound' | 'music' | 'haptics' | 'reducedMotion' | 'highContrast' | 'strips',
    value: boolean,
  ) => void;
  readonly onToggleStepButtons: (value: boolean) => void;
  readonly onToggleLeaderboardOptIn: (value: boolean) => void;
  readonly onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  visible,
  palette,
  settings,
  stepButtonsEnabled,
  leaderboardOptIn,
  storageError,
  onToggleSetting,
  onToggleStepButtons,
  onToggleLeaderboardOptIn,
  onClose,
}) => {
  const rows: readonly {
    readonly key:
      | 'sound'
      | 'music'
      | 'haptics'
      | 'reducedMotion'
      | 'highContrast'
      | 'strips'
      | 'steps'
      | 'leaderboardOptIn';
    readonly label: string;
    readonly value: boolean;
    readonly onChange: (v: boolean) => void;
  }[] = [
    {
      key: 'sound',
      label: 'Sound effects',
      value: settings.sound,
      onChange: (v) => onToggleSetting('sound', v),
    },
    {
      key: 'music',
      label: 'Background music',
      value: settings.music,
      onChange: (v) => onToggleSetting('music', v),
    },
    {
      key: 'haptics',
      label: 'Haptic clicks',
      value: settings.haptics,
      onChange: (v) => onToggleSetting('haptics', v),
    },
    {
      key: 'reducedMotion',
      label: 'Reduced motion',
      value: settings.reducedMotion,
      onChange: (v) => onToggleSetting('reducedMotion', v),
    },
    {
      key: 'highContrast',
      label: 'High-contrast target zones',
      value: settings.highContrast,
      onChange: (v) => onToggleSetting('highContrast', v),
    },
    {
      key: 'strips',
      label: 'Show rope transfer strips',
      value: settings.strips,
      onChange: (v) => onToggleSetting('strips', v),
    },
    {
      key: 'steps',
      label: 'Accessible +/- step buttons',
      value: stepButtonsEnabled,
      onChange: onToggleStepButtons,
    },
    {
      key: 'leaderboardOptIn',
      label: 'Share bests to global leaderboard',
      value: leaderboardOptIn,
      onChange: onToggleLeaderboardOptIn,
    },
  ];

  return (
    <ModalShell visible={visible} palette={palette} onRequestClose={onClose} dismissOnBackdrop>
      <Text style={[TYPE.eyebrow, { color: palette.muted }]}>PREFERENCES</Text>
      <Text style={[TYPE.modalTitle, { color: palette.ink }]}>Make it yours.</Text>
      {rows.map((row) => (
        <View
          key={row.key}
          style={[styles.settingRow, { borderBottomColor: palette.line }]}
        >
          <Text style={[TYPE.body, styles.settingLabel, { color: palette.ink }]}>
            {row.label}
          </Text>
          <Switch
            testID={`setting-${row.key}`}
            value={row.value}
            onValueChange={row.onChange}
            accessibilityLabel={row.label}
            trackColor={{ false: palette.line, true: palette.accent }}
            thumbColor={palette.paper}
          />
        </View>
      ))}
      <Text style={[TYPE.caption, { color: storageError ? palette.miss : palette.muted }]}>
        {storageError ??
          (leaderboardOptIn
            ? 'Local records stay on this device. With global sharing on, your handle and best scores sync online.'
            : 'Global sharing is off. Settings and records stay only on this device.')}
      </Text>
      <CraftButton
        testID="settings-done-btn"
        label="Done"
        variant="primary"
        palette={palette}
        reducedMotion={settings.reducedMotion}
        onPress={onClose}
      />
    </ModalShell>
  );
};

/* -------------------------------- Themes Modal ------------------------------- */
export interface ThemesModalProps {
  readonly visible: boolean;
  readonly palette: ThemePalette;
  readonly activeTheme: ThemeId;
  readonly reducedMotion: boolean;
  readonly onSelectTheme: (theme: ThemeId) => void;
  readonly onClose: () => void;
}

export const ThemesModal: React.FC<ThemesModalProps> = ({
  visible,
  palette,
  activeTheme,
  reducedMotion,
  onSelectTheme,
  onClose,
}) => (
  <ModalShell visible={visible} palette={palette} onRequestClose={onClose} dismissOnBackdrop>
    <Text style={[TYPE.eyebrow, { color: palette.muted }]}>MATERIALS</Text>
    <Text style={[TYPE.modalTitle, { color: palette.ink }]}>Choose a finish.</Text>
    <Text style={[TYPE.body, { color: palette.muted }]}>
      Same rope system. Different materials. No gameplay advantage.
    </Text>
    <View style={styles.swatchGrid}>
      {THEME_LIST.map((item) => {
        const selected = item.id === activeTheme;
        return (
          <Pressable
            key={item.id}
            testID={`theme-${item.id}-btn`}
            accessibilityRole="radio"
            accessibilityState={{ selected }}
            accessibilityLabel={`${item.name}. ${item.subtitle}`}
            onPress={() => onSelectTheme(item.id)}
            style={({ pressed }) => [
              styles.swatchCard,
              {
                backgroundColor: item.paper,
                borderColor: selected ? palette.accent : palette.line,
                borderWidth: selected ? 2 : 1,
                opacity: pressed ? 0.88 : 1,
              },
            ]}
          >
            <View style={styles.swatchChips}>
              <View style={[styles.chipWeight, { backgroundColor: item.weight[1] }]} />
              <View style={[styles.chipMetal, { backgroundColor: item.metal[1] }]} />
            </View>
            <View style={styles.swatchTextWrap}>
              <Text style={[TYPE.button, { color: item.ink }]}>{item.name}</Text>
              <Text style={[TYPE.caption, { color: item.muted }]} numberOfLines={2}>
                {selected ? 'Active finish' : item.isDark ? 'Dark finish' : 'Light finish'}
              </Text>
            </View>
          </Pressable>
        );
      })}
    </View>
    <CraftButton
      testID="themes-done-btn"
      label="Done"
      variant="primary"
      palette={palette}
      reducedMotion={reducedMotion}
      onPress={onClose}
    />
  </ModalShell>
);

/* ------------------------------- Records Modal ------------------------------- */
export interface RecordsModalProps {
  readonly visible: boolean;
  readonly palette: ThemePalette;
  readonly records: LocalRecords;
  readonly storageError: string | null;
  readonly reducedMotion: boolean;
  readonly onCopyLog: () => void;
  readonly onShareLog: () => void;
  readonly onRequestReset: () => void;
  readonly onClose: () => void;
}

export const RecordsModal: React.FC<RecordsModalProps> = ({
  visible,
  palette,
  records,
  storageError,
  reducedMotion,
  onCopyLog,
  onShareLog,
  onRequestReset,
  onClose,
}) => {
  const bestScore = Math.max(records.best.normal, records.best.expert, records.best.practice);
  const lines: readonly [string, string][] = [
    ['Best score', bestScore.toLocaleString()],
    ['Runs / retries', `${records.runs} / ${records.retries}`],
    ['Active play', formatDuration(records.activeSeconds)],
    ['Longest run', formatDuration(records.longestRunSeconds)],
    ['Clears / misses', `${records.clears} / ${records.misses}`],
  ];

  return (
    <ModalShell visible={visible} palette={palette} onRequestClose={onClose} dismissOnBackdrop>
      <Text style={[TYPE.eyebrow, { color: palette.muted }]}>LOCAL RECORDS</Text>
      <Text style={[TYPE.modalTitle, { color: palette.ink }]}>Your workshop.</Text>
      <Text style={[TYPE.body, { color: palette.muted }]}>
        {records.runs === 0
          ? 'No completed runs recorded yet. Play a run to log your first score.'
          : 'Only active gameplay is counted. Lessons and home demos do not affect records.'}
      </Text>
      {lines.map(([label, val]) => (
        <View key={label} style={[styles.statRow, { borderBottomColor: palette.line }]}>
          <Text style={[TYPE.body, { color: palette.muted }]}>{label}</Text>
          <Text style={[TYPE.body, styles.bold, styles.tabular, { color: palette.ink }]}>
            {val}
          </Text>
        </View>
      ))}
      <Text style={[TYPE.caption, { color: storageError ? palette.miss : palette.muted }]}>
        {storageError ?? 'Records are saved locally on this device.'}
      </Text>
      <View style={styles.actionRow}>
        <CraftButton
          testID="records-copy-btn"
          label="Copy log"
          compact
          palette={palette}
          reducedMotion={reducedMotion}
          onPress={onCopyLog}
          style={styles.flex1}
        />
        <CraftButton
          testID="records-share-btn"
          label="Share"
          compact
          palette={palette}
          reducedMotion={reducedMotion}
          onPress={onShareLog}
          style={styles.flex1}
        />
        <CraftButton
          testID="records-reset-btn"
          label="Reset"
          compact
          palette={palette}
          reducedMotion={reducedMotion}
          onPress={onRequestReset}
          style={styles.flex1}
        />
      </View>
      <CraftButton
        testID="records-done-btn"
        label="Done"
        variant="primary"
        palette={palette}
        reducedMotion={reducedMotion}
        onPress={onClose}
      />
    </ModalShell>
  );
};

/* ----------------------------- Reset Confirm Modal --------------------------- */
export interface ResetConfirmModalProps {
  readonly visible: boolean;
  readonly palette: ThemePalette;
  readonly reducedMotion: boolean;
  readonly onConfirmReset: () => void;
  readonly onCancel: () => void;
}

export const ResetConfirmModal: React.FC<ResetConfirmModalProps> = ({
  visible,
  palette,
  reducedMotion,
  onConfirmReset,
  onCancel,
}) => (
  <ModalShell visible={visible} palette={palette} onRequestClose={onCancel}>
    <Text style={[TYPE.modalTitle, { color: palette.ink }]}>Reset local records?</Text>
    <Text style={[TYPE.body, { color: palette.muted }]}>
      This clears all scores and playtest statistics, while keeping your theme and preferences.
    </Text>
    <CraftButton
      testID="reset-confirm-btn"
      label="Reset records"
      variant="danger"
      palette={palette}
      reducedMotion={reducedMotion}
      onPress={onConfirmReset}
    />
    <CraftButton
      testID="reset-cancel-btn"
      label="Cancel"
      variant="primary"
      palette={palette}
      reducedMotion={reducedMotion}
      onPress={onCancel}
    />
  </ModalShell>
);

const styles = StyleSheet.create({
  tabular: {
    fontVariant: ['tabular-nums'],
  },
  bold: {
    fontWeight: '700',
  },
  statRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
    borderBottomWidth: 1,
  },
  settingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    minHeight: TOUCH_TARGET_MIN,
    borderBottomWidth: 1,
    gap: 10,
  },
  settingLabel: {
    flex: 1,
  },
  swatchGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  swatchCard: {
    width: '48.5%',
    minHeight: 78,
    borderRadius: RADII.md,
    padding: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  swatchChips: {
    width: 34,
    height: 34,
    borderRadius: 9,
    overflow: 'hidden',
  },
  chipWeight: {
    flex: 1.5,
  },
  chipMetal: {
    flex: 1,
  },
  swatchTextWrap: {
    flex: 1,
    gap: 2,
  },
  actionRow: {
    flexDirection: 'row',
    gap: 8,
  },
  promptBox: {
    borderWidth: 1,
    borderRadius: RADII.md,
    padding: 12,
    gap: 8,
  },
  promptInput: {
    minHeight: TOUCH_TARGET_MIN,
    borderRadius: RADII.sm,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  flex1: {
    flex: 1,
  },
});
