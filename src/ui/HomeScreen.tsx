import React, { memo } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { RADII, SPACING, TYPE, type ThemeId, type ThemePalette } from '../theme';
import { CraftButton } from './Button';
import { HomeDemo } from './HomeDemo';

export interface HomeScreenProps {
  readonly palette: ThemePalette;
  readonly themeId: ThemeId;
  readonly playerHandle?: string;
  readonly availableRevives?: number;
  readonly highContrast: boolean;
  readonly reducedMotion: boolean;
  readonly storageError: string | null;
  readonly onPlay: () => void;
  readonly onOpenTutorial: () => void;
  readonly onOpenThemes: () => void;
  readonly onOpenRecords: () => void;
  readonly onOpenLeaderboard: () => void;
  readonly onOpenInvite: () => void;
  readonly onOpenSettings: () => void;
}

export const HomeScreen: React.FC<HomeScreenProps> = memo(function HomeScreen({
  palette,
  themeId,
  playerHandle,
  availableRevives = 0,
  highContrast,
  reducedMotion,
  storageError,
  onPlay,
  onOpenTutorial,
  onOpenThemes,
  onOpenRecords,
  onOpenLeaderboard,
  onOpenInvite,
  onOpenSettings,
}) {
    const insets = useSafeAreaInsets();
    const cleanHandle = (playerHandle ?? '').trim();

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
              {cleanHandle ? `PLAYING AS ${cleanHandle.toUpperCase()}` : 'THE CRAFT UPDATE'}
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

          <Text style={[TYPE.caption, styles.modeHint, { color: palette.muted }]}>
            Starts calm. Builds speed and tighter gates every clear.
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
            <CraftButton
              testID="invite-btn"
              label={
                availableRevives > 0
                  ? `Invite friend · ${availableRevives} revive${availableRevives === 1 ? '' : 's'} ready`
                  : 'Invite friend · +1 Revive'
              }
              compact
              palette={palette}
              reducedMotion={reducedMotion}
              onPress={onOpenInvite}
            />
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
