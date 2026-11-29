import React, { memo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MODE_HINTS, type Mode } from '../engine';
import { RADII, SPACING, TYPE, type ThemeId, type ThemePalette } from '../theme';
import { CraftButton } from './Button';
import { HomeDemo } from './HomeDemo';

export interface HomeScreenProps {
  readonly palette: ThemePalette;
  readonly themeId: ThemeId;
  readonly mode: Mode;
  readonly highContrast: boolean;
  readonly reducedMotion: boolean;
  readonly storageError: string | null;
  readonly onSelectMode: (mode: Mode) => void;
  readonly onPlay: () => void;
  readonly onOpenTutorial: () => void;
  readonly onOpenThemes: () => void;
  readonly onOpenRecords: () => void;
  readonly onOpenLeaderboard: () => void;
  readonly onOpenSettings: () => void;
}

const MODES: readonly { readonly id: Mode; readonly label: string }[] = [
  { id: 'normal', label: 'Normal' },
  { id: 'expert', label: 'Expert' },
  { id: 'practice', label: 'Practice' },
];

export const HomeScreen: React.FC<HomeScreenProps> = memo(function HomeScreen({
  palette,
  themeId,
  mode,
  highContrast,
  reducedMotion,
  storageError,
  onSelectMode,
  onPlay,
  onOpenTutorial,
  onOpenThemes,
  onOpenRecords,
  onOpenLeaderboard,
  onOpenSettings,
}) {
    const insets = useSafeAreaInsets();

    return (
      <View
        testID="home-screen"
        style={[
          styles.root,
          {
            backgroundColor: palette.bg,
            paddingTop: Math.max(SPACING.md, insets.top + SPACING.xs),
            paddingBottom: Math.max(SPACING.md, insets.bottom + SPACING.xs),
            paddingLeft: Math.max(17, insets.left + 12),
            paddingRight: Math.max(17, insets.right + 12),
          },
        ]}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
          bounces={false}
        >
          <View style={styles.topBar}>
            <Text style={[TYPE.eyebrow, { color: palette.muted }]}>
              THE CRAFT UPDATE
            </Text>
            <CraftButton
              testID="home-settings-btn"
              label="Settings"
              variant="quiet"
              compact
              palette={palette}
              reducedMotion={reducedMotion}
              onPress={onOpenSettings}
            />
          </View>

          <View style={styles.demoWrap}>
            <HomeDemo
              palette={palette}
              themeId={themeId}
              highContrast={highContrast}
              reducedMotion={reducedMotion}
            />
          </View>

          <View style={styles.hero}>
            <Text
              style={[TYPE.heroTitle, { color: palette.ink }]}
              accessibilityRole="header"
            >
              slackshift.
            </Text>
            <Text style={[TYPE.body, { color: palette.muted }]}>
              Everything is connected.
            </Text>
          </View>

          <View style={styles.modeRow} accessibilityRole="radiogroup" accessibilityLabel="Game mode">
            {MODES.map((m) => (
              <CraftButton
                key={m.id}
                testID={`mode-${m.id}-btn`}
                label={m.label}
                variant="quiet"
                selected={mode === m.id}
                palette={palette}
                reducedMotion={reducedMotion}
                onPress={() => onSelectMode(m.id)}
                style={styles.modeBtn}
              />
            ))}
          </View>

          <Text style={[TYPE.caption, styles.modeHint, { color: palette.muted }]}>
            {MODE_HINTS[mode]}
          </Text>

          <CraftButton
            testID="play-btn"
            label="Play"
            variant="primary"
            palette={palette}
            reducedMotion={reducedMotion}
            onPress={onPlay}
            style={styles.playBtn}
          />

          <View style={styles.navGrid}>
            <View style={styles.navRow}>
              <CraftButton
                testID="learn-btn"
                label="How to play"
                compact
                palette={palette}
                reducedMotion={reducedMotion}
                onPress={onOpenTutorial}
                style={styles.navBtn}
              />
              <CraftButton
                testID="themes-btn"
                label="Materials"
                compact
                palette={palette}
                reducedMotion={reducedMotion}
                onPress={onOpenThemes}
                style={styles.navBtn}
              />
            </View>
            <View style={styles.navRow}>
              <CraftButton
                testID="records-btn"
                label="Records"
                compact
                palette={palette}
                reducedMotion={reducedMotion}
                onPress={onOpenRecords}
                style={styles.navBtn}
              />
              <CraftButton
                testID="leaderboard-btn"
                label="Global"
                compact
                palette={palette}
                reducedMotion={reducedMotion}
                onPress={onOpenLeaderboard}
                style={styles.navBtn}
              />
            </View>
          </View>

          {storageError ? (
            <View
              style={[
                styles.notice,
                { backgroundColor: palette.paper, borderColor: palette.miss },
              ]}
            >
              <Text style={[TYPE.caption, { color: palette.miss }]}>
                {storageError}
              </Text>
            </View>
          ) : null}

          <Text style={[TYPE.caption, styles.footer, { color: palette.muted }]}>
            Offline ready · No ads · Local & optional global records
          </Text>
        </ScrollView>
      </View>
    );
  });

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    maxWidth: 500,
    width: '100%',
    alignSelf: 'center',
    gap: 10,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: SPACING.sm,
  },
  demoWrap: {
    height: 205,
    width: '100%',
  },
  hero: {
    alignItems: 'center',
    marginVertical: 2,
    gap: 2,
  },
  modeRow: {
    flexDirection: 'row',
    gap: 6,
  },
  modeBtn: {
    flex: 1,
    paddingHorizontal: 6,
  },
  modeHint: {
    textAlign: 'center',
    minHeight: 18,
  },
  playBtn: {
    minHeight: 56,
  },
  navGrid: {
    gap: 7,
  },
  navRow: {
    flexDirection: 'row',
    gap: 7,
  },
  navBtn: {
    flex: 1,
    paddingHorizontal: 8,
  },
  notice: {
    borderWidth: 1,
    borderRadius: RADII.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  footer: {
    textAlign: 'center',
    marginTop: 'auto',
    paddingTop: 4,
  },
});
