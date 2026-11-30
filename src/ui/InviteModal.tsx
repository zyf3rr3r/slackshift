import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { REFERRAL_MIN_CLEARS_PROOF } from '../engine';
import { isValidInviteCode, normalizeInviteCode } from '../services';
import { RADII, TOUCH_TARGET_MIN, TYPE, type ThemePalette } from '../theme';
import { CraftButton } from './Button';
import { ModalShell } from './ModalShell';

export interface InviteModalProps {
  readonly visible: boolean;
  readonly palette: ThemePalette;
  readonly inviteCode: string;
  readonly redeemedInviteCode: string;
  readonly verifiedReferralsCount: number;
  readonly availableRevives: number;
  readonly totalClears: number;
  readonly configured: boolean;
  readonly busy: boolean;
  readonly statusMessage: string | null;
  readonly reducedMotion: boolean;
  readonly onShareInvite: () => void;
  readonly onCopyInviteCode: () => void;
  readonly onRefreshReferrals: () => void;
  readonly onRedeemCode: (rawCode: string) => Promise<{ ok: boolean; error: string | null }>;
  readonly onClose: () => void;
}

const InviteContent: React.FC<Omit<InviteModalProps, 'visible'>> = ({
  palette,
  inviteCode,
  redeemedInviteCode,
  verifiedReferralsCount,
  availableRevives,
  totalClears,
  configured,
  busy,
  statusMessage,
  reducedMotion,
  onShareInvite,
  onCopyInviteCode,
  onRefreshReferrals,
  onRedeemCode,
  onClose,
}) => {
  const [draftCode, setDraftCode] = useState('');
  const [claimFeedback, setClaimFeedback] = useState<{ text: string; ok: boolean } | null>(null);
  const [claiming, setClaiming] = useState(false);

  const canClaim = totalClears >= REFERRAL_MIN_CLEARS_PROOF;

  const handleClaimPress = async () => {
    const clean = normalizeInviteCode(draftCode);
    if (!isValidInviteCode(clean)) {
      setClaimFeedback({ text: 'Enter a valid 6-character code.', ok: false });
      return;
    }
    setClaiming(true);
    setClaimFeedback(null);
    const res = await onRedeemCode(clean);
    setClaiming(false);
    if (res.ok) {
      setDraftCode('');
      setClaimFeedback({ text: 'Verified install credited! +1 Revive unlocked.', ok: true });
    } else {
      setClaimFeedback({ text: res.error ?? 'Could not claim code.', ok: false });
    }
  };

  return (
    <>
      <Text style={[TYPE.eyebrow, { color: palette.muted }]}>INVITE & REVIVES</Text>
      <Text style={[TYPE.modalTitle, { color: palette.ink }]}>
        {availableRevives} {availableRevives === 1 ? 'revive' : 'revives'} ready
      </Text>
      <Text style={[TYPE.body, { color: palette.muted }]}>
        A friend must actually install SLACKSHIFT, clear at least {REFERRAL_MIN_CLEARS_PROOF} gates,
        and claim your code inside the app before either of you receives +1 Revive.
      </Text>

      <View
        style={[
          styles.box,
          { backgroundColor: palette.soft, borderColor: palette.line },
        ]}
      >
        <View style={styles.codeHeader}>
          <View>
            <Text style={[TYPE.caption, { color: palette.muted }]}>Your invite code</Text>
            <Text
              testID="invite-own-code"
              style={[TYPE.hudValue, styles.codeText, { color: palette.ink }]}
            >
              {inviteCode || (configured ? 'Reserve...' : 'Offline')}
            </Text>
          </View>
          <Text style={[TYPE.caption, styles.tabular, { color: palette.accent }]}>
            {verifiedReferralsCount} verified {verifiedReferralsCount === 1 ? 'friend' : 'friends'}
          </Text>
        </View>

        <View style={styles.btnRow}>
          <CraftButton
            testID="invite-share-btn"
            label="Share invite"
            variant="primary"
            compact
            disabled={!configured || busy}
            palette={palette}
            reducedMotion={reducedMotion}
            onPress={onShareInvite}
            style={styles.flex1}
          />
          <CraftButton
            testID="invite-copy-btn"
            label="Copy code"
            compact
            disabled={!inviteCode}
            palette={palette}
            reducedMotion={reducedMotion}
            onPress={onCopyInviteCode}
            style={styles.flex1}
          />
        </View>

        <CraftButton
          testID="invite-refresh-btn"
          label={busy ? 'Checking installs...' : 'Check verified installs'}
          compact
          disabled={!configured || busy}
          palette={palette}
          reducedMotion={reducedMotion}
          onPress={onRefreshReferrals}
        />

        {statusMessage ? (
          <Text style={[TYPE.caption, { color: palette.muted }]}>{statusMessage}</Text>
        ) : null}
      </View>

      <View
        style={[
          styles.box,
          { backgroundColor: palette.soft, borderColor: palette.line },
        ]}
      >
        <Text style={[TYPE.button, { color: palette.ink }]}>Have a friend&apos;s code?</Text>
        {redeemedInviteCode ? (
          <Text style={[TYPE.caption, { color: palette.accent }]}>
            Verified install credited for {redeemedInviteCode} (+1 Revive unlocked).
          </Text>
        ) : !canClaim ? (
          <Text style={[TYPE.caption, { color: palette.muted }]}>
            Clear {REFERRAL_MIN_CLEARS_PROOF} gates in gameplay to verify your install first (
            {totalClears}/{REFERRAL_MIN_CLEARS_PROOF}).
          </Text>
        ) : (
          <>
            <View style={styles.btnRow}>
              <TextInput
                testID="invite-redeem-input"
                value={draftCode}
                onChangeText={(txt) => {
                  setDraftCode(normalizeInviteCode(txt));
                  if (claimFeedback) setClaimFeedback(null);
                }}
                placeholder="6-CHAR CODE"
                placeholderTextColor={palette.muted}
                maxLength={6}
                autoCapitalize="characters"
                autoCorrect={false}
                returnKeyType="done"
                onSubmitEditing={() => void handleClaimPress()}
                accessibilityLabel="Friend invite code"
                style={[
                  styles.input,
                  TYPE.body,
                  styles.codeText,
                  {
                    color: palette.ink,
                    backgroundColor: palette.paper,
                    borderColor: palette.line,
                  },
                ]}
              />
              <CraftButton
                testID="invite-redeem-btn"
                label={claiming ? 'Claiming...' : 'Claim +1'}
                variant="primary"
                compact
                disabled={claiming || !configured}
                palette={palette}
                reducedMotion={reducedMotion}
                onPress={() => void handleClaimPress()}
              />
            </View>
            {claimFeedback ? (
              <Text
                style={[
                  TYPE.caption,
                  { color: claimFeedback.ok ? palette.accent : palette.miss },
                ]}
              >
                {claimFeedback.text}
              </Text>
            ) : null}
          </>
        )}
      </View>

      <CraftButton
        testID="invite-done-btn"
        label="Done"
        palette={palette}
        reducedMotion={reducedMotion}
        onPress={onClose}
      />
    </>
  );
};

export const InviteModal: React.FC<InviteModalProps> = ({ visible, ...rest }) => (
  <ModalShell visible={visible} palette={rest.palette} onRequestClose={rest.onClose}>
    {visible ? <InviteContent {...rest} /> : null}
  </ModalShell>
);

const styles = StyleSheet.create({
  box: {
    borderWidth: 1,
    borderRadius: RADII.md,
    padding: 12,
    gap: 8,
  },
  codeHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
  },
  codeText: {
    letterSpacing: 1.4,
    fontVariant: ['tabular-nums'],
  },
  tabular: {
    fontVariant: ['tabular-nums'],
  },
  btnRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  flex1: {
    flex: 1,
  },
  input: {
    flex: 1,
    minHeight: TOUCH_TARGET_MIN,
    borderWidth: 1,
    borderRadius: RADII.sm,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
});
