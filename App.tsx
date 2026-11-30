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
  clamp,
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
  setBoardTimerFraction,
  spawnBurstParticles,
  stepParticles,
  syncBoardGateOnly,
  syncBoardPrefs,
  syncBoardSharedFromState,
  type Particle,
} from './src/runtime';
import {
  FirebaseLeaderboardService,
  HapticsService,
  SlackshiftStorage,
  SoundService,
  createDefaultPersistedData,
  formatPlaytestLog,
  type LeaderboardEntry,
  type PendingLeaderboardSubmission,
  type PersistedData,
} from './src/services';
import { RADII, TYPE, getPalette, type ThemeId } from './src/theme';
import {
  GameScreen,
  HomeScreen,
  LeaderboardModal,
  LessonCompleteModal,
  PauseModal,
  RecordsModal,
  ResetConfirmModal,
  ResultsModal,
  SettingsModal,
  ThemesModal,
} from './src/ui';

type OverlayModal = 'none' | 'settings' | 'themes' | 'records' | 'resetConfirm' | 'leaderboard';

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
  const [services] = useState(() => ({
    storage: new SlackshiftStorage(),
    sound: new SoundService(),
    haptics: new HapticsService(),
    leaderboard: new FirebaseLeaderboardService(),
    boardShared: createBoardSharedValues(),
  }));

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

  const lastFrameMsRef = useRef<number | null>(null);
  const lastLbFetchMsRef = useRef<Record<Mode, number>>({ normal: 0, expert: 0, practice: 0 });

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
    }, 2000);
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
        void flushPendingSubmissions();
      });

    return () => {
      active = false;
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
      sound.dispose();
    };
  }, [services, flushPendingSubmissions]);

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
          setResultsSyncText('Posted to Global standings.');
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
          case 'ropeMoved': {
            sound.play('ropeTick');
            break;
          }
          case 'laneAligned': {
            sound.play('align');
            haptics.trigger('align');
            break;
          }
          case 'gateCleared': {
            sound.play(ev.perfect ? 'perfect' : 'clear', { combo: ev.combo });
            haptics.trigger(ev.perfect ? 'perfect' : 'clear');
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
            bumpCancelToken();

            if (ev.reason === 'out_of_lives') {
              const beatPreviousBest = ev.score > previousBestAtRunStartRef.current;
              sound.play(beatPreviousBest && ev.score > 0 ? 'newBest' : 'gameOver');
            }

            if (ev.score > 0) {
              const showStatus = ev.reason === 'out_of_lives';
              if (!currentPersisted.profile.leaderboardOptIn) {
                if (showStatus) setResultsSyncText('Global leaderboard sharing is off in Settings.');
              } else if (!currentPersisted.profile.handle) {
                if (showStatus) {
                  setResultsSyncText('Set a workshop handle in Global to post this score.');
                }
              } else {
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
            sound.play('clear');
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
    [services, bumpCancelToken, persistData, submitScoreForRun],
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

  // Monotonic frame loop: Skia + Reanimated bar update every frame via SharedValues;
  // React HUD re-renders only on discrete events or 0.1s text boundary changes (~10Hz max).
  useEffect(() => {
    if (gameState.status !== 'playing') {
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

      if (gameStateRef.current.status === 'playing') {
        const shared = services.boardShared;
        const uiLengths: RopeLengths = [shared.len0.value, shared.len1.value, shared.len2.value];
        const prevState = gameStateRef.current;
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

        setBoardTimerFraction(
          shared,
          clamp(result.state.gate.timer / Math.max(0.001, result.state.gate.period), 0, 1),
        );

        const gateChanged = result.state.gate.number !== prevState.gate.number;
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

        if (
          result.events.length > 0 ||
          result.state.status !== prevState.status ||
          gateChanged ||
          nextTenths !== prevTenths ||
          nextElapsedSec !== prevElapsedSec ||
          flashChanged
        ) {
          setGameState(result.state);
        }
      }

      if (gameStateRef.current.status === 'playing') {
        rafId = requestAnimationFrame(frame);
      }
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [gameState.status, services, handleEngineEvents]);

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
    if (!persistedRef.current.profile.tutorialCompleted) {
      persistData({
        ...persistedRef.current,
        profile: { ...persistedRef.current.profile, tutorialCompleted: true },
      });
    }
    startNewRun('normal', false);
  }, [persistData, startNewRun]);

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
        profile: { ...persistedRef.current.profile, leaderboardOptIn: value },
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

  const handleLaneAligned = useCallback(
    (lane: LaneIndex, lengths: RopeLengths) => {
      services.sound.play('align');
      services.haptics.trigger('align');
      const cur = gameStateRef.current;
      if (cur.status === 'tutorial') {
        dispatch({ type: 'moveBob', lane, targetLength: lengths[lane] });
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

  const handleCommitLengths = useCallback((lengths: RopeLengths) => {
    const cur = gameStateRef.current;
    if (cur.status !== 'playing' && cur.status !== 'tutorial') {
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
  }, []);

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

  const handleSaveHandle = useCallback(
    async (nextHandle: string): Promise<{ ok: boolean; error: string | null }> => {
      let data: PersistedData = {
        ...persistedRef.current,
        profile: { ...persistedRef.current.profile, handle: nextHandle },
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

      if (services.leaderboard.isConfigured() && data.profile.leaderboardOptIn) {
        await flushPendingSubmissions();
        void loadLeaderboardForMode('normal');
      }

      return { ok: true, error: null };
    },
    [services, persistData, flushPendingSubmissions, loadLeaderboardForMode],
  );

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
  const isNewBest = gameState.status === 'over' && gameState.score > previousBestAtRunStart;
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
              onRopeTickAudio={handleRopeTickAudio}
              onLaneAligned={handleLaneAligned}
              onCommitLengths={handleCommitLengths}
              onMovePair={handleMovePair}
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
