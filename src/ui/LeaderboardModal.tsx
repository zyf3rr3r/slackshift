import React, { useState } from 'react';
import {
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import type { Mode } from '../engine';
import { validateHandle, type LeaderboardEntry } from '../services';
import { RADII, SPACING, TOUCH_TARGET_MIN, TYPE, type ThemePalette } from '../theme';
import { CraftButton } from './Button';

export interface LeaderboardModalProps {
  readonly visible: boolean;
  readonly palette: ThemePalette;
  readonly selectedMode: Mode;
  readonly handle: string;
  readonly currentUid: string | null;
  readonly configured: boolean;
  readonly loading: boolean;
  readonly error: string | null;
  readonly cachedAgeLabel: string | null;
  readonly entries: readonly LeaderboardEntry[];
  readonly pendingCount: number;
  readonly reducedMotion: boolean;
  readonly onSelectMode: (mode: Mode) => void;
  readonly onSaveHandle: (nextHandle: string) => Promise<{ ok: boolean; error: string | null }>;
  readonly onRefresh: () => void;
  readonly onClose: () => void;
}

const MODES: readonly { readonly id: Mode; readonly label: string }[] = [
  { id: 'normal', label: 'Normal' },
  { id: 'expert', label: 'Expert' },
  { id: 'practice', label: 'Practice' },
];

type LeaderboardCardProps = Omit<LeaderboardModalProps, 'visible'>;

const LeaderboardCard: React.FC<LeaderboardCardProps> = ({
  palette,
  selectedMode,
  handle,
  currentUid,
  configured,
  loading,
  error,
  cachedAgeLabel,
  entries,
  pendingCount,
  reducedMotion,
  onSelectMode,
  onSaveHandle,
  onRefresh,
  onClose,
}) => {
  const [draftHandle, setDraftHandle] = useState(handle);
  const [handleFeedback, setHandleFeedback] = useState<string | null>(null);
  const [savingHandle, setSavingHandle] = useState(false);

  const handleSavePress = async () => {
    const check = validateHandle(draftHandle);
    if (!check.ok) {
      setHandleFeedback(check.error);
      return;
    }
    setSavingHandle(true);
    const res = await onSaveHandle(check.handle);
    setSavingHandle(false);
    if (res.ok) {
      setHandleFeedback('Handle saved.');
    } else {
      setHandleFeedback(res.error ?? 'Could not save handle.');
    }
  };

  const myIndex = currentUid ? entries.findIndex((e) => e.uid === currentUid) : -1;
  const myEntry = myIndex >= 0 ? entries[myIndex] : null;

  return (
    <View
      accessibilityViewIsModal
      style={[
        styles.card,
        {
          backgroundColor: palette.paper,
          borderColor: palette.line,
        },
      ]}
    >
      <View style={styles.headerRow}>
        <View style={styles.headerTitleWrap}>
          <Text style={[TYPE.modalTitle, { color: palette.ink }]}>Global standings</Text>
          <Text style={[TYPE.caption, { color: palette.muted }]}>
            Top verified personal bests per mode.
          </Text>
        </View>
        <CraftButton
          testID="leaderboard-refresh-btn"
          label={loading ? 'Syncing' : 'Refresh'}
          compact
          disabled={loading || !configured}
          palette={palette}
          reducedMotion={reducedMotion}
          onPress={onRefresh}
        />
      </View>

      <View
        style={styles.modeRow}
        accessibilityRole="tablist"
        accessibilityLabel="Leaderboard mode"
      >
        {MODES.map((m) => (
          <CraftButton
            key={m.id}
            testID={`lb-mode-${m.id}`}
            label={m.label}
            variant="quiet"
            compact
            selected={selectedMode === m.id}
            palette={palette}
            reducedMotion={reducedMotion}
            onPress={() => onSelectMode(m.id)}
            style={styles.modeBtn}
          />
        ))}
      </View>

      <View
        style={[
          styles.handleBox,
          { backgroundColor: palette.soft, borderColor: palette.line },
        ]}
      >
        <Text style={[TYPE.caption, styles.handleLabel, { color: palette.ink }]}>
          Workshop handle
        </Text>
        <View style={styles.handleRow}>
          <TextInput
            testID="lb-handle-input"
            value={draftHandle}
            onChangeText={(txt) => {
              setDraftHandle(txt);
              if (handleFeedback) setHandleFeedback(null);
            }}
            placeholder="Enter 3 to 16 chars"
            placeholderTextColor={palette.muted}
            maxLength={16}
            autoCapitalize="none"
            autoCorrect={false}
            returnKeyType="done"
            onSubmitEditing={() => void handleSavePress()}
            accessibilityLabel="Player handle for global leaderboard"
            style={[
              styles.input,
              TYPE.body,
              {
                color: palette.ink,
                backgroundColor: palette.paper,
                borderColor: palette.line,
              },
            ]}
          />
          <CraftButton
            testID="lb-handle-save"
            label={savingHandle ? 'Saving' : 'Save'}
            compact
            disabled={savingHandle}
            palette={palette}
            reducedMotion={reducedMotion}
            onPress={() => void handleSavePress()}
          />
        </View>
        {handleFeedback ? (
          <Text
            style={[
              TYPE.caption,
              {
                color: handleFeedback === 'Handle saved.' ? palette.accent : palette.miss,
              },
            ]}
          >
            {handleFeedback}
          </Text>
        ) : pendingCount > 0 ? (
          <Text style={[TYPE.caption, { color: palette.muted }]}>
            {pendingCount} local best {pendingCount === 1 ? 'run' : 'runs'} queued to sync.
          </Text>
        ) : null}
      </View>

      {!configured ? (
        <View
          style={[
            styles.stateBox,
            { backgroundColor: palette.soft, borderColor: palette.line },
          ]}
        >
          <Text style={[TYPE.button, { color: palette.ink }]}>
            Global sync is not connected in this build.
          </Text>
          <Text style={[TYPE.caption, { color: palette.muted }]}>
            Add your Firebase project ID and API key in .env, publish firestore.rules, and rebuild
            to share scores worldwide.
          </Text>
        </View>
      ) : loading && entries.length === 0 ? (
        <View
          style={[
            styles.stateBox,
            { backgroundColor: palette.soft, borderColor: palette.line },
          ]}
        >
          <Text style={[TYPE.body, { color: palette.ink }]}>Loading global standings...</Text>
          <Text style={[TYPE.caption, { color: palette.muted }]}>
            Fetching {selectedMode} records from Firestore.
          </Text>
        </View>
      ) : error && entries.length === 0 ? (
        <View
          style={[
            styles.stateBox,
            { backgroundColor: palette.soft, borderColor: palette.miss },
          ]}
        >
          <Text style={[TYPE.button, { color: palette.miss }]}>{error}</Text>
          <Text style={[TYPE.caption, { color: palette.muted }]}>
            Your local records remain safe on this device.
          </Text>
          <CraftButton
            testID="lb-retry-btn"
            label="Retry"
            compact
            palette={palette}
            reducedMotion={reducedMotion}
            onPress={onRefresh}
          />
        </View>
      ) : entries.length === 0 ? (
        <View
          style={[
            styles.stateBox,
            { backgroundColor: palette.soft, borderColor: palette.line },
          ]}
        >
          <Text style={[TYPE.button, { color: palette.ink }]}>
            No global scores for {selectedMode} yet.
          </Text>
          <Text style={[TYPE.caption, { color: palette.muted }]}>
            Save a workshop handle and complete a run to claim #1.
          </Text>
        </View>
      ) : (
        <View style={styles.listWrap}>
          {error && cachedAgeLabel ? (
            <View
              style={[
                styles.offlineBanner,
                { backgroundColor: palette.soft, borderColor: palette.line },
              ]}
            >
              <Text style={[TYPE.caption, { color: palette.muted, flex: 1 }]}>
                Offline: showing saved standings ({cachedAgeLabel})
              </Text>
              <Pressable onPress={onRefresh} accessibilityRole="button" hitSlop={8}>
                <Text style={[TYPE.caption, styles.bold, { color: palette.accent }]}>Retry</Text>
              </Pressable>
            </View>
          ) : null}

          <FlatList
            data={entries}
            keyExtractor={(item) => `${item.mode}:${item.uid}`}
            style={styles.list}
            showsVerticalScrollIndicator
            renderItem={({ item, index }) => {
              const isMe = currentUid !== null && item.uid === currentUid;
              const isTopThree = index < 3;
              return (
                <View
                  style={[
                    styles.row,
                    {
                      borderBottomColor: palette.line,
                      backgroundColor: isMe ? palette.soft : 'transparent',
                    },
                  ]}
                >
                  <Text
                    style={[
                      TYPE.button,
                      styles.rankCol,
                      styles.tabular,
                      { color: isTopThree ? palette.accent : palette.muted },
                    ]}
                  >
                    #{index + 1}
                  </Text>
                  <View style={styles.nameCol}>
                    <Text
                      style={[TYPE.body, styles.bold, { color: palette.ink }]}
                      numberOfLines={1}
                    >
                      {item.handle}
                      {isMe ? ' (You)' : ''}
                    </Text>
                    <Text style={[TYPE.caption, styles.tabular, { color: palette.muted }]}>
                      {item.clears} clears · {item.accuracy}% acc
                    </Text>
                  </View>
                  <Text
                    style={[
                      TYPE.hudValue,
                      styles.tabular,
                      { color: isMe ? palette.accent : palette.ink },
                    ]}
                  >
                    {item.score.toLocaleString()}
                  </Text>
                </View>
              );
            }}
          />
        </View>
      )}

      {myEntry ? (
        <View
          style={[
            styles.myFooter,
            { backgroundColor: palette.soft, borderColor: palette.accent },
          ]}
        >
          <Text style={[TYPE.caption, styles.bold, { color: palette.ink }]}>
            Your rank: #{myIndex + 1} · {myEntry.handle}
          </Text>
          <Text style={[TYPE.button, styles.tabular, { color: palette.accent }]}>
            {myEntry.score.toLocaleString()}
          </Text>
        </View>
      ) : null}

      <CraftButton
        testID="leaderboard-done-btn"
        label="Done"
        variant="primary"
        palette={palette}
        reducedMotion={reducedMotion}
        onPress={onClose}
      />
    </View>
  );
};

export const LeaderboardModal: React.FC<LeaderboardModalProps> = ({ visible, ...rest }) => (
  <Modal
    visible={visible}
    transparent
    animationType="fade"
    statusBarTranslucent
    onRequestClose={rest.onClose}
  >
    <View style={[styles.backdrop, { backgroundColor: rest.palette.scrim }]}>
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={rest.onClose}
        accessibilityLabel="Close global standings"
        accessibilityRole="button"
      />
      {visible ? <LeaderboardCard {...rest} /> : null}
    </View>
  </Modal>
);

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: SPACING.md,
  },
  card: {
    width: '100%',
    maxWidth: 460,
    maxHeight: '90%',
    borderRadius: RADII.xl,
    borderWidth: 1,
    padding: 20,
    gap: 12,
    elevation: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.24,
    shadowRadius: 24,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerTitleWrap: {
    flex: 1,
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
  handleBox: {
    borderRadius: RADII.md,
    borderWidth: 1,
    padding: 10,
    gap: 6,
  },
  handleLabel: {
    fontWeight: '700',
  },
  handleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  input: {
    flex: 1,
    minHeight: TOUCH_TARGET_MIN,
    borderRadius: RADII.sm,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  stateBox: {
    borderRadius: RADII.md,
    borderWidth: 1,
    padding: 16,
    gap: 8,
    alignItems: 'flex-start',
  },
  listWrap: {
    maxHeight: 280,
    gap: 6,
  },
  offlineBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: RADII.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  list: {
    maxHeight: 245,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
    paddingHorizontal: 8,
    borderBottomWidth: 1,
    borderRadius: RADII.sm,
    gap: 8,
  },
  rankCol: {
    width: 36,
  },
  nameCol: {
    flex: 1,
    gap: 1,
  },
  myFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderRadius: RADII.md,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
  bold: {
    fontWeight: '700',
  },
});
