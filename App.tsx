import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  AppState,
  BackHandler,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  LANE_LABELS,
  computeAligned,
  createInitialState,
  createRuntimeSeed,
  stepGame,
  type EngineEvent,
  type GameCommand,
  type LaneIndex,
  type Mode,
  type PairIndex,
  type RopeLengths,
  type RunState,
} from './src/engine';
import {
  createBoardSharedValues,
  spawnBurstParticles,
  stepParticles,
  syncBoardDynamicFrame,
  syncBoardGateOnly,
  syncBoardPrefs,
  syncBoardSharedFromState,
  type Particle,
} from './src/runtime';
import {
  FirebaseLeaderboardService,
  FirebaseReferralService,
  HapticsService,
  SlackshiftStorage,
  SoundService,
  buildInviteShareMessage,
  createDefaultPersistedData,
  formatPlaytestLog,
  getAvailableRevives,
  type LeaderboardEntry,
  type PendingLeaderboardSubmission,
  type PersistedData,
} from './src/services';
import { RADII, TYPE, getPalette, type ThemeId } from './src/theme';
import {
  GameScreen,
  HomeScreen,
  InviteModal,
  LeaderboardModal,
  LessonCompleteModal,
  PauseModal,
  RecordsModal,
  ResetConfirmModal,
  ResultsModal,
  SettingsModal,
  ThemesModal,
} from './src/ui';

type OverlayModal =
  | 'none'
  | 'settings'
  | 'themes'
  | 'records'
  | 'resetConfirm'
  | 'leaderboard'
  | 'invite';

function formatCachedAge(fetchedAtMs: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - fetchedAtMs) / 1000));
  if (diffSec < 60) return 'just now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

export default function App() {
  const [services] = useState(() => {
    const leaderboard = new FirebaseLeaderboardService();
    return {
      storage: new SlackshiftStorage(),
      sound: new SoundService(),
      haptics: new HapticsService(),
      leaderboard,
      referrals: new FirebaseReferralService(leaderboard),
      boardShared: createBoardSharedValues(),
    };
  });

  const [persisted, setPersisted] = useState<PersistedData>(() => createDefaultPersistedData(false));
  const persistedRef = useRef(persisted);

  const [storageError, setStorageError] = useState<string | null>(null);
  const [stepButtonsEnabled, setStepButtonsEnabled] = useState(false);

  const [gameState, setGameState] = useState<RunState>(() => createInitialState('normal'));
  const gameStateRef = useRef(gameState);

  const [particles, setParticles] = useState<readonly Particle[]>([]);
  const particlesRef = useRef<readonly Particle[]>(particles);

  const [overlay, setOverlay] = useState<OverlayModal>('none');
  const [returnToPauseOnSettingsClose, setReturnToPauseOnSettingsClose] = useState(false);
  const [cancelToken, setCancelToken] = useState(0);
  const [previousBestAtRunStart, setPreviousBestAtRunStart] = useState(0);
  const previousBestAtRunStartRef = useRef(0);
  const [toastText, setToastText] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [lbLoading, setLbLoading] = useState(false);
  const [lbError, setLbError] = useState<string | null>(null);
  const [lbEntries, setLbEntries] = useState<readonly LeaderboardEntry[]>([]);
  const [lbCachedAge, setLbCachedAge] = useState<string | null>(null);
  const [resultsSyncText, setResultsSyncText] = useState<string | null>(null);

  const [inviteBusy, setInviteBusy] = useState(false);
  const [inviteStatusText, setInviteStatusText] = useState<string | null>(null);
  const [reviveStatusText, setReviveStatusText] = useState<string | null>(null);

  const lastFrameMsRef = useRef<number | null>(null);
  const lastLbFetchMsRef = useRef<Record<Mode, number>>({ normal: 0, expert: 0, practice: 0 });
  const lastRunSubmissionRef = useRef<PendingLeaderboardSubmission | null>(null);
  const reviveBaselineRef = useRef<{
    runId: number;
    clears: number;
    misses: number;
    elapsed: number;
  } | null>(null);

  useEffect(() => {
    persistedRef.current = persisted;
  }, [persisted]);

  useEffect(() => {
    gameStateRef.current = gameState;
  }, [gameState]);

  useEffect(() => {
    particlesRef.current = particles;
  }, [particles]);

  useEffect(() => {
    syncBoardPrefs(
      services.boardShared,
      persisted.settings.reducedMotion,
      persisted.settings.strips,
      gameState.status === 'playing' || gameState.status === 'tutorial',
    );
  }, [
    services,
    persisted.settings.reducedMotion,
    persisted.settings.strips,
    gameState.status,
  ]);

  const showToast = useCallback((message: string) => {
    setToastText(message);
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = setTimeout(() => {
      setToastText(null);
    }, 2200);
  }, []);

  const persistData = useCallback(
    (next: PersistedData) => {
      persistedRef.current = next;
      setPersisted(next);
      void services.storage.save(next).then((ok) => {
        if (!ok) {
          setStorageError(services.storage.getLastWriteError() ?? 'Unable to save local data.');
        } else {
          setStorageError(null);
        }
      });
    },
    [services],
  );

  const flushPendingSubmissions = useCallback(async (): Promise<PersistedData> => {
    let data = persistedRef.current;
    if (!services.leaderboard.isConfigured() || !data.profile.leaderboardOptIn) {
      return data;
    }

    let changed = false;
    for (const m of ['normal', 'expert', 'practice'] as const) {
      const sub = data.pendingSubmissions[m];
      if (!sub) continue;
      const res = await services.leaderboard.submitScore(sub, data.firebaseSession);
      if (res.session && res.session !== data.firebaseSession) {
        data = { ...data, firebaseSession: res.session };
        changed = true;
      }
      if (res.ok || res.skippedReason === 'invalid_score') {
        data = services.storage.clearPendingSubmission(data, m);
        changed = true;
      }
    }

    if (changed) {
      persistData(data);
    }
    return data;
  }, [services, persistData]);

  const syncReferralState = useCallback(
    async (explicitCheck: boolean): Promise<{ ok: boolean; code: string; available: number }> => {
      let data = persistedRef.current;
      if (!services.leaderboard.isConfigured()) {
        return {
          ok: false,
          code: data.profile.inviteCode,
          available: getAvailableRevives(data.profile),
        };
      }

      if (explicitCheck) {
        setInviteBusy(true);
      }

      const codeRes = await services.referrals.ensureInviteCode(
        data.profile.inviteCode,
        data.firebaseSession,
      );
      if (codeRes.session && codeRes.session !== data.firebaseSession) {
        data = { ...persistedRef.current, firebaseSession: codeRes.session };
      } else {
        data = persistedRef.current;
      }
      if (codeRes.ok && codeRes.code && codeRes.code !== data.profile.inviteCode) {
        data = {
          ...data,
          profile: { ...data.profile, inviteCode: codeRes.code },
        };
      }

      const countRes = await services.referrals.fetchVerifiedReferralCount(data.firebaseSession);
      if (countRes.session && countRes.session !== data.firebaseSession) {
        data = { ...data, firebaseSession: countRes.session };
      }

      let nextAvailable = getAvailableRevives(data.profile);
      if (countRes.ok) {
        const nextVerified = Math.max(data.profile.verifiedReferralsCount, countRes.count);
        if (nextVerified !== data.profile.verifiedReferralsCount) {
          data = {
            ...data,
            profile: { ...data.profile, verifiedReferralsCount: nextVerified },
          };
        }
        nextAvailable = getAvailableRevives(data.profile);
      }

      if (data !== persistedRef.current) {
        persistData(data);
      }

      if (explicitCheck) {
        setInviteBusy(false);
        const msg = countRes.ok
          ? nextAvailable > 0
            ? `${nextAvailable} revive${nextAvailable === 1 ? '' : 's'} ready to use.`
            : 'No new verified friend installs yet.'
          : (countRes.error ?? codeRes.error ?? 'Could not check installs right now.');
        setInviteStatusText(msg);
        setReviveStatusText(msg);
      }

      return {
        ok: codeRes.ok || countRes.ok,
        code: data.profile.inviteCode,
        available: nextAvailable,
      };
    },
    [services, persistData],
  );

  const loadLeaderboardForMode = useCallback(
    async (mode: Mode) => {
      const cached = persistedRef.current.leaderboardCache[mode];
      if (cached) {
        setLbEntries(cached.entries);
        setLbCachedAge(formatCachedAge(cached.fetchedAtMs));
      } else {
        setLbEntries([]);
        setLbCachedAge(null);
      }

      if (!services.leaderboard.isConfigured()) {
        setLbLoading(false);
        setLbError(null);
        return;
      }

      const now = Date.now();
      if (cached && now - lastLbFetchMsRef.current[mode] < 5_000) {
        setLbLoading(false);
        setLbError(null);
        return;
      }
      lastLbFetchMsRef.current[mode] = now;

      setLbLoading(true);
      setLbError(null);
      await flushPendingSubmissions();

      const res = await services.leaderboard.fetchStandings(mode, 50);
      setLbLoading(false);
      if (res.ok) {
        setLbEntries(res.entries);
        setLbCachedAge(null);
        setLbError(null);
        const updated = services.storage.updateLeaderboardCache(
          persistedRef.current,
          mode,
          res.entries,
        );
        persistData(updated);
      } else {
        lastLbFetchMsRef.current[mode] = 0;
        setLbError(res.error ?? 'Unable to reach global standings.');
        if (cached) {
          setLbCachedAge(formatCachedAge(cached.fetchedAtMs));
        }
      }
    },
    [services, flushPendingSubmissions, persistData],
  );

  useEffect(() => {
    let active = true;
    const { sound, storage, haptics } = services;
    void sound.init();

    void AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((osReduced) => storage.load(osReduced))
      .then((loaded) => {
        if (!active) {
          return;
        }
        persistedRef.current = loaded.data;
        setPersisted(loaded.data);
        sound.setEnabled(loaded.data.settings.sound);
        sound.setMusicEnabled(loaded.data.settings.music);
        sound.setMusicContext('home');
        haptics.setEnabled(loaded.data.settings.haptics);
        setGameState((prev) =>
          prev.status === 'home' ? { ...prev, mode: loaded.data.settings.mode } : prev,
        );
        if (loaded.error) {
          setStorageError(loaded.error);
        }
        void flushPendingSubmissions().then(() => {
          if (active) {
            void syncReferralState(false);
          }
        });
      });

    return () => {
      active = false;
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
      sound.dispose();
    };
  }, [services, flushPendingSubmissions, syncReferralState]);

  useEffect(() => {
    services.sound.setEnabled(persisted.settings.sound);
    services.sound.setMusicEnabled(persisted.settings.music);
    services.haptics.setEnabled(persisted.settings.haptics);
  }, [services, persisted.settings.sound, persisted.settings.music, persisted.settings.haptics]);

  useEffect(() => {
    const ctx =
      gameState.status === 'playing' || gameState.status === 'tutorial'
        ? 'playing'
        : gameState.status === 'paused'
          ? 'paused'
          : gameState.status === 'over' || gameState.status === 'lessonDone'
            ? 'over'
            : 'home';
    services.sound.setMusicContext(ctx);
  }, [services, gameState.status]);

  const bumpCancelToken = useCallback(() => {
    setCancelToken((n) => n + 1);
  }, []);

  const submitScoreForRun = useCallback(
    async (submission: PendingLeaderboardSubmission, showResultMessage: boolean) => {
      let data = services.storage.queuePendingSubmission(persistedRef.current, submission);
      persistData(data);

      if (!services.leaderboard.isConfigured()) {
        if (showResultMessage) {
          setResultsSyncText('Saved locally. Firebase project not configured for global sync.');
        }
        return;
      }

      const res = await services.leaderboard.submitScore(submission, data.firebaseSession);
      if (res.session && res.session !== data.firebaseSession) {
        data = { ...persistedRef.current, firebaseSession: res.session };
      } else {
        data = persistedRef.current;
      }

      if (res.ok) {
        data = services.storage.clearPendingSubmission(data, submission.mode);
        persistData(data);
        if (showResultMessage) {
          setResultsSyncText(`Posted high score to Global standings as ${submission.handle}.`);
        }
      } else {
        persistData(data);
        if (showResultMessage) {
          setResultsSyncText(res.error ?? 'Queued for global sync when online.');
        }
      }
    },
    [services, persistData],
  );

  const handleEngineEvents = useCallback(
    (events: readonly EngineEvent[], nextState: RunState) => {
      const { storage, sound, haptics } = services;
      let currentPersisted = persistedRef.current;
      let shouldPersist = false;

      for (const ev of events) {
        switch (ev.type) {
          case 'runStarted': {
            previousBestAtRunStartRef.current = currentPersisted.records.best[ev.mode];
            setPreviousBestAtRunStart(currentPersisted.records.best[ev.mode]);
            setResultsSyncText(null);
            setReviveStatusText(null);
            lastRunSubmissionRef.current = null;
            reviveBaselineRef.current = null;
            currentPersisted = storage.recordRunStarted(currentPersisted, ev.isRetry);
            currentPersisted = storage.withCheckpoint(currentPersisted, {
              runId: ev.runId,
              mode: ev.mode,
              score: 0,
              clears: 0,
              misses: 0,
              elapsed: 0,
            });
            shouldPersist = true;
            sound.unlockFromGesture();
            sound.play('start');
            break;
          }
          case 'runRevived': {
            sound.play('start');
            haptics.trigger('clear');
            break;
          }
          case 'ropeMoved': {
            sound.play('ropeTick');
            break;
          }
          case 'laneAligned': {
            sound.play('align');
            haptics.trigger('align');
            break;
          }
          case 'clampedBlocked': {
            sound.play('button');
            haptics.trigger('button');
            showToast(`Lane ${LANE_LABELS[ev.lane]} is clamped — pull another lane or strip.`);
            break;
          }
          case 'twistIntroduced': {
            haptics.trigger('clear');
            break;
          }
          case 'gateCleared': {
            sound.play(ev.perfect || ev.goldenHit || ev.overdrive ? 'perfect' : 'clear', {
              combo: ev.combo,
            });
            haptics.trigger(ev.perfect || ev.goldenHit ? 'perfect' : 'clear');
            const nextParticles = spawnBurstParticles(
              particlesRef.current,
              true,
              currentPersisted.settings.reducedMotion,
            );
            particlesRef.current = nextParticles;
            setParticles(nextParticles);
            currentPersisted = storage.withCheckpoint(currentPersisted, {
              runId: nextState.runId,
              mode: nextState.mode,
              score: nextState.score,
              clears: nextState.clears,
              misses: nextState.misses,
              elapsed: nextState.elapsed,
            });
            shouldPersist = true;
            break;
          }
          case 'gateMissed': {
            sound.play('miss');
            haptics.trigger('miss');
            const nextParticles = spawnBurstParticles(
              particlesRef.current,
              false,
              currentPersisted.settings.reducedMotion,
            );
            particlesRef.current = nextParticles;
            setParticles(nextParticles);
            if (nextState.status === 'playing') {
              currentPersisted = storage.withCheckpoint(currentPersisted, {
                runId: nextState.runId,
                mode: nextState.mode,
                score: nextState.score,
                clears: nextState.clears,
                misses: nextState.misses,
                elapsed: nextState.elapsed,
              });
              shouldPersist = true;
            }
            break;
          }
          case 'runEnded': {
            const base = reviveBaselineRef.current;
            if (base && base.runId === ev.runId) {
              currentPersisted = storage.recordRevivedRunDelta(currentPersisted, {
                mode: ev.mode,
                score: ev.score,
                extraClears: Math.max(0, ev.clears - base.clears),
                extraMisses: Math.max(0, ev.misses - base.misses),
                extraElapsed: Math.max(0, ev.elapsed - base.elapsed),
              });
              reviveBaselineRef.current = null;
              shouldPersist = true;
            } else {
              const committed = storage.commitRunOnce(currentPersisted, {
                runId: ev.runId,
                mode: ev.mode,
                score: ev.score,
                clears: ev.clears,
                misses: ev.misses,
                elapsed: ev.elapsed,
              });
              if (committed.committed) {
                currentPersisted = committed.data;
                shouldPersist = true;
              }
            }
            bumpCancelToken();

            if (ev.reason === 'out_of_lives') {
              const beatPreviousBest = ev.score > previousBestAtRunStartRef.current;
              sound.play(beatPreviousBest && ev.score > 0 ? 'newBest' : 'gameOver');
            }

            if (ev.score > 0) {
              const showStatus = ev.reason === 'out_of_lives';
              const accuracy = Math.round(
                (100 * ev.clears) / Math.max(1, ev.clears + ev.misses),
              );
              const sub: PendingLeaderboardSubmission = {
                mode: ev.mode,
                handle: currentPersisted.profile.handle,
                score: ev.score,
                clears: ev.clears,
                misses: ev.misses,
                accuracy,
                elapsedSeconds: ev.elapsed,
                updatedAt: new Date().toISOString(),
              };

              if (showStatus) {
                lastRunSubmissionRef.current = sub;
              }

              if (!currentPersisted.profile.handle) {
                if (showStatus && currentPersisted.profile.globalPromptAnswered) {
                  setResultsSyncText('Set an in-game name in Global to record high scores.');
                }
              } else if (!currentPersisted.profile.leaderboardOptIn) {
                if (showStatus) {
                  setResultsSyncText('Global leaderboard sharing is off in Settings.');
                }
              } else if (
                previousBestAtRunStartRef.current > 0 &&
                ev.score <= previousBestAtRunStartRef.current
              ) {
                if (showStatus) {
                  setResultsSyncText(
                    `Global best stays at ${previousBestAtRunStartRef.current.toLocaleString()} (beat it to update).`,
                  );
                }
              } else {
                if (shouldPersist) {
                  persistData(currentPersisted);
                  shouldPersist = false;
                }
                void submitScoreForRun(sub, showStatus);
              }
            }
            break;
          }
          case 'tutorialStepCompleted': {
            sound.play(ev.done ? 'perfect' : 'clear');
            haptics.trigger('tutorialStep');
            bumpCancelToken();
            if (ev.done && !currentPersisted.profile.tutorialCompleted) {
              currentPersisted = {
                ...currentPersisted,
                profile: { ...currentPersisted.profile, tutorialCompleted: true },
              };
              shouldPersist = true;
            }
            break;
          }
        }
      }

      if (shouldPersist) {
        persistData(currentPersisted);
      }
    },
    [services, bumpCancelToken, persistData, submitScoreForRun, showToast],
  );

  const dispatch = useCallback(
    (command: GameCommand) => {
      const result = stepGame(gameStateRef.current, command);
      gameStateRef.current = result.state;
      syncBoardSharedFromState(services.boardShared, result.state);
      setGameState(result.state);
      if (result.events.length > 0) {
        handleEngineEvents(result.events, result.state);
      }
    },
    [services, handleEngineEvents],
  );

  // Monotonic frame loop for active play and Step 4 timed tutorial gate
  const shouldRunFrameLoop =
    gameState.status === 'playing' ||
    (gameState.status === 'tutorial' && gameState.tutorialStep === 3);

  useEffect(() => {
    if (!shouldRunFrameLoop) {
      lastFrameMsRef.current = null;
      return;
    }

    let rafId = 0;
    lastFrameMsRef.current = typeof performance !== 'undefined' ? performance.now() : Date.now();

    const frame = () => {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const prevMs = lastFrameMsRef.current ?? now;
      lastFrameMsRef.current = now;
      const dt = Math.max(0, (now - prevMs) / 1000);

      const cur = gameStateRef.current;
      const activeTick =
        cur.status === 'playing' || (cur.status === 'tutorial' && cur.tutorialStep === 3);

      if (activeTick) {
        const shared = services.boardShared;
        const uiLengths: RopeLengths = [shared.len0.value, shared.len1.value, shared.len2.value];
        const prevState = cur;
        const syncedState: RunState =
          uiLengths[0] !== prevState.lengths[0] ||
          uiLengths[1] !== prevState.lengths[1] ||
          uiLengths[2] !== prevState.lengths[2]
            ? {
                ...prevState,
                lengths: uiLengths,
                gate: {
                  ...prevState.gate,
                  aligned: computeAligned(
                    uiLengths,
                    prevState.gate.target,
                    prevState.gate.band,
                  ),
                },
              }
            : prevState;

        const result = stepGame(syncedState, { type: 'tick', dt });
        gameStateRef.current = result.state;

        syncBoardDynamicFrame(shared, result.state);

        const gateChanged =
          result.state.gate.number !== prevState.gate.number ||
          result.state.tutorialStep !== prevState.tutorialStep;
        if (gateChanged) {
          syncBoardGateOnly(shared, result.state);
        }

        if (
          result.state.status === 'playing' &&
          result.state.gate.timer > 0 &&
          result.state.gate.timer / Math.max(0.001, result.state.gate.period) < 0.25
        ) {
          services.sound.play('tickUrgent');
        }

        if (result.events.length > 0) {
          handleEngineEvents(result.events, result.state);
        }

        if (particlesRef.current.length > 0) {
          const stepped = stepParticles(particlesRef.current, Math.min(0.05, dt));
          particlesRef.current = stepped;
          setParticles(stepped);
        }

        const prevTenths = Math.round(Math.max(0, prevState.gate.timer) * 10);
        const nextTenths = Math.round(Math.max(0, result.state.gate.timer) * 10);
        const prevElapsedSec = Math.floor(prevState.elapsed);
        const nextElapsedSec = Math.floor(result.state.elapsed);
        const flashChanged = (prevState.flash !== null) !== (result.state.flash !== null);
        const bannerChanged =
          (prevState.twistBanner !== null) !== (result.state.twistBanner !== null);

        if (
          result.events.length > 0 ||
          result.state.status !== prevState.status ||
          gateChanged ||
          nextTenths !== prevTenths ||
          nextElapsedSec !== prevElapsedSec ||
          flashChanged ||
          bannerChanged
        ) {
          setGameState(result.state);
        }
      }

      const nextStatus = gameStateRef.current.status;
      if (
        nextStatus === 'playing' ||
        (nextStatus === 'tutorial' && gameStateRef.current.tutorialStep === 3)
      ) {
        rafId = requestAnimationFrame(frame);
      }
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [shouldRunFrameLoop, services, handleEngineEvents]);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextAppState) => {
      services.sound.setAppActive(nextAppState === 'active');
      if (nextAppState !== 'active') {
        const s = gameStateRef.current;
        if (s.status === 'playing' || s.status === 'tutorial') {
          bumpCancelToken();
          const shared = services.boardShared;
          const currentLengths: RopeLengths = [
            shared.len0.value,
            shared.len1.value,
            shared.len2.value,
          ];
          gameStateRef.current = { ...s, lengths: currentLengths };
          if (s.status === 'playing') {
            const checkpointed = services.storage.withCheckpoint(persistedRef.current, {
              runId: s.runId,
              mode: s.mode,
              score: s.score,
              clears: s.clears,
              misses: s.misses,
              elapsed: s.elapsed,
            });
            persistData(checkpointed);
          }
          dispatch({ type: 'pause' });
        }
      }
    });
    return () => sub.remove();
  }, [services, bumpCancelToken, dispatch, persistData]);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (overlay === 'resetConfirm') {
        setOverlay('records');
        return true;
      }
      if (overlay === 'settings') {
        setOverlay('none');
        if (returnToPauseOnSettingsClose) {
          setReturnToPauseOnSettingsClose(false);
        }
        return true;
      }
      if (overlay !== 'none') {
        setOverlay('none');
        return true;
      }

      const status = gameStateRef.current.status;
      if (status === 'playing' || status === 'tutorial') {
        bumpCancelToken();
        dispatch({ type: 'pause' });
        return true;
      }
      if (status === 'paused') {
        lastFrameMsRef.current = null;
        dispatch({ type: 'resume' });
        return true;
      }
      if (status === 'over' || status === 'lessonDone') {
        dispatch({ type: 'goHome' });
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [overlay, returnToPauseOnSettingsClose, bumpCancelToken, dispatch]);

  const startNewRun = useCallback(
    (mode: Mode, isRetry: boolean) => {
      services.sound.unlockFromGesture();
      services.sound.restartMusic('playing');
      setOverlay('none');
      setReturnToPauseOnSettingsClose(false);
      particlesRef.current = [];
      setParticles([]);
      bumpCancelToken();
      const seed = createRuntimeSeed(Date.now(), Math.random());
      dispatch({ type: 'startRun', mode, seed, isRetry });
    },
    [services, bumpCancelToken, dispatch],
  );

  const startTutorial = useCallback(() => {
    services.sound.unlockFromGesture();
    services.sound.restartMusic('playing');
    services.sound.play('start');
    setOverlay('none');
    setReturnToPauseOnSettingsClose(false);
    particlesRef.current = [];
    setParticles([]);
    bumpCancelToken();
    dispatch({ type: 'startTutorial' });
  }, [services, bumpCancelToken, dispatch]);

  const handlePlayPress = useCallback(() => {
    if (!persistedRef.current.profile.tutorialCompleted) {
      startTutorial();
    } else {
      startNewRun('normal', false);
    }
  }, [startTutorial, startNewRun]);

  const handleSkipTutorial = useCallback(() => {
    services.sound.play('button');
    if (!persistedRef.current.profile.tutorialCompleted) {
      persistData({
        ...persistedRef.current,
        profile: { ...persistedRef.current.profile, tutorialCompleted: true },
      });
    }
    startNewRun('normal', false);
  }, [services, persistData, startNewRun]);

  const handleToggleSetting = useCallback(
    (
      key: 'sound' | 'music' | 'haptics' | 'reducedMotion' | 'highContrast' | 'strips',
      value: boolean,
    ) => {
      const next: PersistedData = {
        ...persistedRef.current,
        settings: { ...persistedRef.current.settings, [key]: value },
      };
      persistData(next);
      if (key === 'sound' && value) {
        services.sound.setEnabled(true);
        services.sound.play('align');
      } else if (key === 'music') {
        services.sound.setMusicEnabled(value);
        if (value) {
          services.sound.unlockFromGesture();
        }
      } else {
        services.sound.play('button');
      }
      if (key === 'haptics' && value) {
        services.haptics.setEnabled(true);
        services.haptics.trigger('button');
      }
    },
    [services, persistData],
  );

  const handleToggleLeaderboardOptIn = useCallback(
    (value: boolean) => {
      const next: PersistedData = {
        ...persistedRef.current,
        profile: {
          ...persistedRef.current.profile,
          leaderboardOptIn: value,
          globalPromptAnswered: true,
        },
      };
      persistData(next);
    },
    [persistData],
  );

  const handleSelectTheme = useCallback(
    (theme: ThemeId) => {
      services.sound.unlockFromGesture();
      services.sound.play('button');
      services.haptics.trigger('button');
      const next: PersistedData = {
        ...persistedRef.current,
        settings: { ...persistedRef.current.settings, theme },
      };
      persistData(next);
    },
    [services, persistData],
  );

  const handleRopeTickAudio = useCallback(() => {
    services.sound.play('ropeTick');
  }, [services]);

  const handleClampedBlocked = useCallback(
    (lane: LaneIndex) => {
      services.sound.play('button');
      services.haptics.trigger('button');
      showToast(`Lane ${LANE_LABELS[lane]} is clamped — pull another lane or strip.`);
    },
    [services, showToast],
  );

  const handleTutorialProgress = useCallback(
    (lengths: RopeLengths) => {
      if (gameStateRef.current.status === 'tutorial') {
        dispatch({ type: 'syncLengths', lengths });
      }
    },
    [dispatch],
  );

  const handleLaneAligned = useCallback(
    (_lane: LaneIndex, lengths: RopeLengths) => {
      services.sound.play('align');
      services.haptics.trigger('align');
      const cur = gameStateRef.current;
      if (cur.status === 'tutorial') {
        dispatch({ type: 'syncLengths', lengths });
      } else {
        gameStateRef.current = {
          ...cur,
          lengths,
          gate: {
            ...cur.gate,
            aligned: computeAligned(lengths, cur.gate.target, cur.gate.band),
          },
        };
      }
    },
    [services, dispatch],
  );

  const handleCommitLengths = useCallback(
    (lengths: RopeLengths) => {
      const cur = gameStateRef.current;
      if (cur.status === 'tutorial') {
        dispatch({ type: 'syncLengths', lengths });
        return;
      }
      if (cur.status !== 'playing') {
        return;
      }
      gameStateRef.current = {
        ...cur,
        lengths,
        gate: {
          ...cur.gate,
          aligned: computeAligned(lengths, cur.gate.target, cur.gate.band),
        },
      };
    },
    [dispatch],
  );

  const handleMovePair = useCallback(
    (pairIndex: PairIndex, delta: number) => {
      const cur = gameStateRef.current;
      const shared = services.boardShared;
      const latest: RopeLengths = [shared.len0.value, shared.len1.value, shared.len2.value];
      if (
        latest[0] !== cur.lengths[0] ||
        latest[1] !== cur.lengths[1] ||
        latest[2] !== cur.lengths[2]
      ) {
        gameStateRef.current = { ...cur, lengths: latest };
      }
      const from = pairIndex as LaneIndex;
      const to = (pairIndex + 1) as LaneIndex;
      dispatch({ type: 'movePair', from, to, delta });
    },
    [services, dispatch],
  );

  const handleOpenLeaderboard = useCallback(() => {
    setOverlay('leaderboard');
    void loadLeaderboardForMode('normal');
  }, [loadLeaderboardForMode]);

  const handleOpenInvite = useCallback(() => {
    setInviteStatusText(null);
    setOverlay('invite');
    void syncReferralState(false);
  }, [syncReferralState]);

  const handleSaveHandle = useCallback(
    async (nextHandle: string): Promise<{ ok: boolean; error: string | null }> => {
      let data: PersistedData = {
        ...persistedRef.current,
        profile: {
          ...persistedRef.current.profile,
          handle: nextHandle,
          leaderboardOptIn: true,
          globalPromptAnswered: true,
        },
      };

      for (const m of ['normal', 'expert', 'practice'] as const) {
        const sub = data.pendingSubmissions[m];
        if (sub) {
          data = {
            ...data,
            pendingSubmissions: {
              ...data.pendingSubmissions,
              [m]: { ...sub, handle: nextHandle },
            },
          };
        }
      }
      persistData(data);

      if (services.leaderboard.isConfigured()) {
        await flushPendingSubmissions();
        void loadLeaderboardForMode('normal');
      }

      return { ok: true, error: null };
    },
    [services, persistData, flushPendingSubmissions, loadLeaderboardForMode],
  );

  const handleSaveNameAndRecordGlobal = useCallback(
    async (nextHandle: string): Promise<{ ok: boolean; error: string | null }> => {
      const data: PersistedData = {
        ...persistedRef.current,
        profile: {
          ...persistedRef.current.profile,
          handle: nextHandle,
          leaderboardOptIn: true,
          globalPromptAnswered: true,
        },
      };
      persistData(data);
      services.sound.play('button');

      const pendingSub = lastRunSubmissionRef.current;
      if (pendingSub) {
        const namedSub: PendingLeaderboardSubmission = { ...pendingSub, handle: nextHandle };
        lastRunSubmissionRef.current = namedSub;
        await submitScoreForRun(namedSub, true);
      }

      return { ok: true, error: null };
    },
    [services, persistData, submitScoreForRun],
  );

  const handleDeclineGlobalPrompt = useCallback(() => {
    services.sound.play('button');
    persistData({
      ...persistedRef.current,
      profile: {
        ...persistedRef.current.profile,
        leaderboardOptIn: false,
        globalPromptAnswered: true,
      },
    });
    setResultsSyncText('Kept local only. You can enable Global anytime in Settings.');
  }, [services, persistData]);

  const handleShareInvite = useCallback(async () => {
    services.sound.play('button');
    let code = persistedRef.current.profile.inviteCode;
    if (!code) {
      const synced = await syncReferralState(true);
      code = synced.code;
    }
    if (!code) {
      showToast('Connect to the internet first to reserve your invite code.');
      return;
    }
    try {
      await Share.share({ message: buildInviteShareMessage(code) });
    } catch {
      await Clipboard.setStringAsync(buildInviteShareMessage(code)).catch(() => {});
      showToast(`Invite code ${code} copied`);
    }
  }, [services, syncReferralState, showToast]);

  const handleCopyInviteCode = useCallback(() => {
    services.sound.play('button');
    const code = persistedRef.current.profile.inviteCode;
    if (!code) return;
    void Clipboard.setStringAsync(code)
      .then(() => showToast(`Copied invite code ${code}`))
      .catch(() => showToast('Could not copy invite code'));
  }, [services, showToast]);

  const handleRedeemInviteCode = useCallback(
    async (rawCode: string): Promise<{ ok: boolean; error: string | null }> => {
      let data = persistedRef.current;
      const res = await services.referrals.redeemInviteCode(
        rawCode,
        data.records.clears,
        data.firebaseSession,
      );
      if (res.session && res.session !== data.firebaseSession) {
        data = { ...persistedRef.current, firebaseSession: res.session };
      } else {
        data = persistedRef.current;
      }

      if (res.ok) {
        data = {
          ...data,
          profile: {
            ...data.profile,
            redeemedInviteCode: res.code,
          },
        };
        persistData(data);
        services.sound.play('newBest');
        services.haptics.trigger('perfect');
        return { ok: true, error: null };
      }

      if (data !== persistedRef.current) {
        persistData(data);
      }
      return { ok: false, error: res.error ?? 'Could not claim invite code.' };
    },
    [services, persistData],
  );

  const handleReviveWithToken = useCallback(() => {
    const cur = gameStateRef.current;
    const curData = persistedRef.current;
    if (cur.status !== 'over' || cur.revivesUsed > 0 || getAvailableRevives(curData.profile) <= 0) {
      return;
    }

    reviveBaselineRef.current = {
      runId: cur.runId,
      clears: cur.clears,
      misses: cur.misses,
      elapsed: cur.elapsed,
    };

    const nextData = services.storage.withCheckpoint(
      {
        ...curData,
        profile: {
          ...curData.profile,
          revivesConsumed: curData.profile.revivesConsumed + 1,
        },
      },
      {
        runId: cur.runId,
        mode: cur.mode,
        score: cur.score,
        clears: cur.clears,
        misses: cur.misses,
        elapsed: cur.elapsed,
      },
    );
    persistData(nextData);
    setResultsSyncText(null);
    setReviveStatusText(null);
    lastRunSubmissionRef.current = null;
    services.sound.unlockFromGesture();
    services.sound.restartMusic('playing');
    dispatch({ type: 'revive' });
  }, [services, persistData, dispatch]);

  const handleCopyLog = useCallback(() => {
    const text = formatPlaytestLog(persistedRef.current.records);
    void Clipboard.setStringAsync(text)
      .then(() => showToast('Copied playtest log'))
      .catch(() => showToast('Could not copy log'));
  }, [showToast]);

  const handleShareLog = useCallback(() => {
    const text = formatPlaytestLog(persistedRef.current.records);
    void Share.share({ message: text }).catch(() => {
      showToast('Share unavailable on this device');
    });
  }, [showToast]);

  const handleConfirmReset = useCallback(() => {
    const next = services.storage.resetRecordsOnly(persistedRef.current);
    persistData(next);
    services.sound.play('button');
    services.sound.restartMusic('home');
    setOverlay('records');
    showToast('Local records cleared');
  }, [services, persistData, showToast]);

  const palette = useMemo(() => getPalette(persisted.settings.theme), [persisted.settings.theme]);
  const activeModeBest = Math.max(
    persisted.records.best.normal,
    persisted.records.best.expert,
    persisted.records.best.practice,
  );
  const availableRevives = getAvailableRevives(persisted.profile);
  const isNewBest = gameState.status === 'over' && gameState.score > previousBestAtRunStart;
  const showGlobalNamePrompt =
    gameState.status === 'over' &&
    gameState.score > 0 &&
    !persisted.profile.handle &&
    !persisted.profile.globalPromptAnswered;

  const pendingCount = useMemo(
    () =>
      (['normal', 'expert', 'practice'] as const).filter(
        (m) => persisted.pendingSubmissions[m] !== null,
      ).length,
    [persisted.pendingSubmissions],
  );

  return (
    <GestureHandlerRootView style={styles.flex1}>
      <SafeAreaProvider>
        <View style={[styles.flex1, { backgroundColor: palette.bg }]}>
          <StatusBar style={palette.isDark ? 'light' : 'dark'} />

          {gameState.status === 'home' ? (
            <HomeScreen
              palette={palette}
              themeId={persisted.settings.theme}
              playerHandle={persisted.profile.handle}
              availableRevives={availableRevives}
              highContrast={persisted.settings.highContrast}
              reducedMotion={persisted.settings.reducedMotion}
              storageError={storageError}
              onPlay={handlePlayPress}
              onOpenTutorial={startTutorial}
              onOpenThemes={() => {
                services.sound.unlockFromGesture();
                services.sound.play('button');
                setOverlay('themes');
              }}
              onOpenRecords={() => {
                services.sound.unlockFromGesture();
                services.sound.play('button');
                setOverlay('records');
              }}
              onOpenLeaderboard={() => {
                services.sound.unlockFromGesture();
                services.sound.play('button');
                handleOpenLeaderboard();
              }}
              onOpenInvite={() => {
                services.sound.unlockFromGesture();
                services.sound.play('button');
                handleOpenInvite();
              }}
              onOpenSettings={() => {
                services.sound.unlockFromGesture();
                services.sound.play('button');
                setReturnToPauseOnSettingsClose(false);
                setOverlay('settings');
              }}
            />
          ) : (
            <GameScreen
              palette={palette}
              themeId={persisted.settings.theme}
              state={gameState}
              shared={services.boardShared}
              bestScore={activeModeBest}
              stripsEnabled={persisted.settings.strips}
              stepButtonsEnabled={stepButtonsEnabled}
              highContrast={persisted.settings.highContrast}
              reducedMotion={persisted.settings.reducedMotion}
              particles={particles}
              cancelToken={cancelToken}
              onGoHome={() => {
                services.sound.play('button');
                bumpCancelToken();
                dispatch({ type: 'goHome' });
              }}
              onPause={() => {
                services.sound.play('button');
                bumpCancelToken();
                dispatch({ type: 'pause' });
              }}
              onSkipTutorial={handleSkipTutorial}
              onRopeTickAudio={handleRopeTickAudio}
              onLaneAligned={handleLaneAligned}
              onCommitLengths={handleCommitLengths}
              onMovePair={handleMovePair}
              onClampedBlocked={handleClampedBlocked}
              onTutorialProgress={handleTutorialProgress}
            />
          )}

          <PauseModal
            visible={gameState.status === 'paused' && overlay === 'none'}
            palette={palette}
            isTutorial={gameState.resumeStatus === 'tutorial'}
            elapsed={gameState.elapsed}
            clears={gameState.clears}
            reducedMotion={persisted.settings.reducedMotion}
            onResume={() => {
              services.sound.play('button');
              lastFrameMsRef.current = null;
              dispatch({ type: 'resume' });
            }}
            onSkipTutorial={handleSkipTutorial}
            onOpenSettings={() => {
              services.sound.play('button');
              setReturnToPauseOnSettingsClose(true);
              setOverlay('settings');
            }}
            onRestart={() => {
              if (gameState.resumeStatus === 'tutorial') {
                startTutorial();
              } else {
                startNewRun('normal', true);
              }
            }}
            onGoHome={() => {
              services.sound.play('button');
              bumpCancelToken();
              dispatch({ type: 'goHome' });
            }}
          />

          <ResultsModal
            visible={gameState.status === 'over' && overlay === 'none'}
            palette={palette}
            mode={gameState.mode}
            score={gameState.score}
            isNewBest={isNewBest}
            bestScore={Math.max(gameState.score, activeModeBest)}
            clears={gameState.clears}
            misses={gameState.misses}
            elapsed={gameState.elapsed}
            reducedMotion={persisted.settings.reducedMotion}
            globalSyncText={resultsSyncText}
            showGlobalNamePrompt={showGlobalNamePrompt}
            onSaveNameAndRecordGlobal={handleSaveNameAndRecordGlobal}
            onKeepLocalOnly={handleDeclineGlobalPrompt}
            canRevive={gameState.revivesUsed === 0}
            availableRevives={availableRevives}
            inviteCode={persisted.profile.inviteCode}
            checkingRevives={inviteBusy}
            reviveStatusText={reviveStatusText}
            configured={services.leaderboard.isConfigured()}
            onReviveWithToken={handleReviveWithToken}
            onShareInvite={() => void handleShareInvite()}
            onCheckRevives={() => void syncReferralState(true)}
            onRetry={() => startNewRun('normal', true)}
            onOpenLeaderboard={() => {
              services.sound.play('button');
              handleOpenLeaderboard();
            }}
            onGoHome={() => {
              services.sound.play('button');
              dispatch({ type: 'goHome' });
            }}
          />

          <LessonCompleteModal
            visible={gameState.status === 'lessonDone' && overlay === 'none'}
            palette={palette}
            reducedMotion={persisted.settings.reducedMotion}
            onStartRun={() => startNewRun('normal', false)}
            onGoHome={() => {
              services.sound.play('button');
              dispatch({ type: 'goHome' });
            }}
          />

          <SettingsModal
            visible={overlay === 'settings'}
            palette={palette}
            settings={persisted.settings}
            stepButtonsEnabled={stepButtonsEnabled}
            leaderboardOptIn={persisted.profile.leaderboardOptIn}
            storageError={storageError}
            onToggleSetting={handleToggleSetting}
            onToggleStepButtons={setStepButtonsEnabled}
            onToggleLeaderboardOptIn={handleToggleLeaderboardOptIn}
            onClose={() => {
              setOverlay('none');
              if (returnToPauseOnSettingsClose) {
                setReturnToPauseOnSettingsClose(false);
              }
            }}
          />

          <ThemesModal
            visible={overlay === 'themes'}
            palette={palette}
            activeTheme={persisted.settings.theme}
            reducedMotion={persisted.settings.reducedMotion}
            onSelectTheme={handleSelectTheme}
            onClose={() => setOverlay('none')}
          />

          <RecordsModal
            visible={overlay === 'records'}
            palette={palette}
            records={persisted.records}
            storageError={storageError}
            reducedMotion={persisted.settings.reducedMotion}
            onCopyLog={handleCopyLog}
            onShareLog={handleShareLog}
            onRequestReset={() => setOverlay('resetConfirm')}
            onClose={() => setOverlay('none')}
          />

          <ResetConfirmModal
            visible={overlay === 'resetConfirm'}
            palette={palette}
            reducedMotion={persisted.settings.reducedMotion}
            onConfirmReset={handleConfirmReset}
            onCancel={() => setOverlay('records')}
          />

          <LeaderboardModal
            visible={overlay === 'leaderboard'}
            palette={palette}
            handle={persisted.profile.handle}
            currentUid={persisted.firebaseSession?.uid ?? null}
            configured={services.leaderboard.isConfigured()}
            loading={lbLoading}
            error={lbError}
            cachedAgeLabel={lbCachedAge}
            entries={lbEntries}
            pendingCount={pendingCount}
            reducedMotion={persisted.settings.reducedMotion}
            onSaveHandle={handleSaveHandle}
            onRefresh={() => void loadLeaderboardForMode('normal')}
            onClose={() => setOverlay('none')}
          />

          <InviteModal
            visible={overlay === 'invite'}
            palette={palette}
            inviteCode={persisted.profile.inviteCode}
            redeemedInviteCode={persisted.profile.redeemedInviteCode}
            verifiedReferralsCount={persisted.profile.verifiedReferralsCount}
            availableRevives={availableRevives}
            totalClears={persisted.records.clears}
            configured={services.leaderboard.isConfigured()}
            busy={inviteBusy}
            statusMessage={inviteStatusText}
            reducedMotion={persisted.settings.reducedMotion}
            onShareInvite={() => void handleShareInvite()}
            onCopyInviteCode={handleCopyInviteCode}
            onRefreshReferrals={() => void syncReferralState(true)}
            onRedeemCode={handleRedeemInviteCode}
            onClose={() => setOverlay('none')}
          />

          {toastText ? (
            <View
              pointerEvents="none"
              accessibilityLiveRegion="polite"
              style={[styles.toast, { backgroundColor: palette.ink }]}
            >
              <Text style={[TYPE.caption, { color: palette.paper }]}>{toastText}</Text>
            </View>
          ) : null}
        </View>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  flex1: {
    flex: 1,
  },
  toast: {
    position: 'absolute',
    bottom: 24,
    alignSelf: 'center',
    borderRadius: RADII.md,
    paddingHorizontal: 16,
    paddingVertical: 10,
    elevation: 6,
  },
});
