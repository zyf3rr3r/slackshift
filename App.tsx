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
  createInitialState,
  createRuntimeSeed,
  stepGame,
  type EngineEvent,
  type GameCommand,
  type LaneIndex,
  type Mode,
  type PairIndex,
  type RunState,
} from './src/engine';
import { spawnBurstParticles, stepParticles, type Particle } from './src/runtime';
import {
  HapticsService,
  SlackshiftStorage,
  SoundService,
  createDefaultPersistedData,
  formatPlaytestLog,
  type PersistedData,
} from './src/services';
import { RADII, TYPE, getPalette, type ThemeId } from './src/theme';
import {
  GameScreen,
  HomeScreen,
  LessonCompleteModal,
  PauseModal,
  RecordsModal,
  ResetConfirmModal,
  ResultsModal,
  SettingsModal,
  ThemesModal,
} from './src/ui';

type OverlayModal = 'none' | 'settings' | 'themes' | 'records' | 'resetConfirm';

export default function App() {
  const [services] = useState(() => ({
    storage: new SlackshiftStorage(),
    sound: new SoundService(),
    haptics: new HapticsService(),
  }));

  const [persisted, setPersisted] = useState<PersistedData>(() => createDefaultPersistedData(false));
  const persistedRef = useRef(persisted);

  const [storageError, setStorageError] = useState<string | null>(null);
  const [stepButtonsEnabled, setStepButtonsEnabled] = useState(false);

  const [gameState, setGameState] = useState<RunState>(() => createInitialState('normal'));
  const gameStateRef = useRef(gameState);

  const [particles, setParticles] = useState<readonly Particle[]>([]);
  const particlesRef = useRef<readonly Particle[]>(particles);

  useEffect(() => {
    persistedRef.current = persisted;
  }, [persisted]);

  useEffect(() => {
    gameStateRef.current = gameState;
  }, [gameState]);

  useEffect(() => {
    particlesRef.current = particles;
  }, [particles]);

  const [overlay, setOverlay] = useState<OverlayModal>('none');
  const [returnToPauseOnSettingsClose, setReturnToPauseOnSettingsClose] = useState(false);
  const [cancelToken, setCancelToken] = useState(0);
  const [previousBestAtRunStart, setPreviousBestAtRunStart] = useState(0);
  const [toastText, setToastText] = useState<string | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const lastFrameMsRef = useRef<number | null>(null);

  const showToast = useCallback((message: string) => {
    setToastText(message);
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = setTimeout(() => {
      setToastText(null);
    }, 2000);
  }, []);

  const persistData = useCallback((next: PersistedData) => {
    persistedRef.current = next;
    setPersisted(next);
    void services.storage.save(next).then((ok) => {
      if (!ok) {
        setStorageError(services.storage.getLastWriteError() ?? 'Unable to save local data.');
      } else {
        setStorageError(null);
      }
    });
  }, [services]);

  // Load persisted settings, records, OS reduced-motion preference, and audio pool once on startup.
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
        haptics.setEnabled(loaded.data.settings.haptics);
        setGameState((prev) =>
          prev.status === 'home' ? { ...prev, mode: loaded.data.settings.mode } : prev,
        );
        if (loaded.error) {
          setStorageError(loaded.error);
        }
      });

    return () => {
      active = false;
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
      sound.dispose();
    };
  }, [services]);

  // Keep audio & haptics services aligned with settings toggles.
  useEffect(() => {
    services.sound.setEnabled(persisted.settings.sound);
    services.haptics.setEnabled(persisted.settings.haptics);
  }, [services, persisted.settings.sound, persisted.settings.haptics]);

  const bumpCancelToken = useCallback(() => {
    setCancelToken((n) => n + 1);
  }, []);

  const handleEngineEvents = useCallback(
    (events: readonly EngineEvent[], nextState: RunState) => {
      const { storage, sound, haptics } = services;

      let currentPersisted = persistedRef.current;
      let shouldPersist = false;

      for (const ev of events) {
        switch (ev.type) {
          case 'runStarted': {
            setPreviousBestAtRunStart(currentPersisted.records.best[ev.mode]);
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
            sound.play(ev.perfect ? 'perfect' : 'clear');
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
            break;
          }
          case 'tutorialStepCompleted': {
            sound.play('clear');
            haptics.trigger('tutorialStep');
            bumpCancelToken();
            break;
          }
        }
      }

      if (shouldPersist) {
        persistData(currentPersisted);
      }
    },
    [services, bumpCancelToken, persistData],
  );

  const dispatch = useCallback(
    (command: GameCommand) => {
      const result = stepGame(gameStateRef.current, command);
      gameStateRef.current = result.state;
      setGameState(result.state);
      if (result.events.length > 0) {
        handleEngineEvents(result.events, result.state);
      }
    },
    [handleEngineEvents],
  );

  // Monotonic frame loop active strictly while status === 'playing'.
  useEffect(() => {
    if (gameState.status !== 'playing') {
      lastFrameMsRef.current = null;
      return;
    }

    let rafId = 0;
    lastFrameMsRef.current = typeof performance !== 'undefined' ? performance.now() : Date.now();

    const frame = () => {
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const prev = lastFrameMsRef.current ?? now;
      lastFrameMsRef.current = now;
      const dt = Math.max(0, (now - prev) / 1000);

      if (gameStateRef.current.status === 'playing') {
        dispatch({ type: 'tick', dt });
        if (particlesRef.current.length > 0) {
          const stepped = stepParticles(particlesRef.current, Math.min(0.05, dt));
          particlesRef.current = stepped;
          setParticles(stepped);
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
  }, [gameState.status, dispatch]);

  // Pause & checkpoint on background/inactive so background time never punishes the player.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextAppState) => {
      if (nextAppState !== 'active') {
        const s = gameStateRef.current;
        if (s.status === 'playing' || s.status === 'tutorial') {
          bumpCancelToken();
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

  // Android hardware back button handling.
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
      setOverlay('none');
      setReturnToPauseOnSettingsClose(false);
      particlesRef.current = [];
      setParticles([]);
      bumpCancelToken();
      const seed = createRuntimeSeed(Date.now(), Math.random());
      dispatch({ type: 'startRun', mode, seed, isRetry });
    },
    [bumpCancelToken, dispatch],
  );

  const startTutorial = useCallback(() => {
    setOverlay('none');
    setReturnToPauseOnSettingsClose(false);
    particlesRef.current = [];
    setParticles([]);
    bumpCancelToken();
    dispatch({ type: 'startTutorial' });
  }, [bumpCancelToken, dispatch]);

  const handleSelectMode = useCallback(
    (mode: Mode) => {
      services.haptics.trigger('button');
      const next: PersistedData = {
        ...persistedRef.current,
        settings: { ...persistedRef.current.settings, mode },
      };
      persistData(next);
      setGameState((prev) => (prev.status === 'home' ? { ...prev, mode } : prev));
    },
    [services, persistData],
  );

  const handleToggleSetting = useCallback(
    (key: 'sound' | 'haptics' | 'reducedMotion' | 'highContrast' | 'strips', value: boolean) => {
      const next: PersistedData = {
        ...persistedRef.current,
        settings: { ...persistedRef.current.settings, [key]: value },
      };
      persistData(next);
      if (key === 'sound' && value) {
        services.sound.setEnabled(true);
        services.sound.play('align');
      }
      if (key === 'haptics' && value) {
        services.haptics.setEnabled(true);
        services.haptics.trigger('button');
      }
    },
    [services, persistData],
  );

  const handleSelectTheme = useCallback(
    (theme: ThemeId) => {
      services.haptics.trigger('button');
      const next: PersistedData = {
        ...persistedRef.current,
        settings: { ...persistedRef.current.settings, theme },
      };
      persistData(next);
    },
    [services, persistData],
  );

  const handleMoveBob = useCallback(
    (lane: LaneIndex, targetLength: number) => {
      dispatch({ type: 'moveBob', lane, targetLength });
    },
    [dispatch],
  );

  const handleMovePair = useCallback(
    (pairIndex: PairIndex, delta: number) => {
      const from = pairIndex as LaneIndex;
      const to = (pairIndex + 1) as LaneIndex;
      dispatch({ type: 'movePair', from, to, delta });
    },
    [dispatch],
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
    setOverlay('records');
    showToast('Local records cleared');
  }, [services, persistData, showToast]);

  const palette = useMemo(() => getPalette(persisted.settings.theme), [persisted.settings.theme]);
  const activeModeBest = persisted.records.best[gameState.mode];
  const isNewBest = gameState.status === 'over' && gameState.score > previousBestAtRunStart;

  return (
    <GestureHandlerRootView style={styles.flex1}>
      <SafeAreaProvider>
        <View style={[styles.flex1, { backgroundColor: palette.bg }]}>
          <StatusBar style={palette.isDark ? 'light' : 'dark'} />

          {gameState.status === 'home' ? (
            <HomeScreen
              palette={palette}
              themeId={persisted.settings.theme}
              mode={persisted.settings.mode}
              highContrast={persisted.settings.highContrast}
              reducedMotion={persisted.settings.reducedMotion}
              storageError={storageError}
              onSelectMode={handleSelectMode}
              onPlay={() => startNewRun(persisted.settings.mode, false)}
              onOpenTutorial={startTutorial}
              onOpenThemes={() => setOverlay('themes')}
              onOpenRecords={() => setOverlay('records')}
              onOpenSettings={() => {
                setReturnToPauseOnSettingsClose(false);
                setOverlay('settings');
              }}
            />
          ) : (
            <GameScreen
              palette={palette}
              themeId={persisted.settings.theme}
              state={gameState}
              bestScore={activeModeBest}
              stripsEnabled={persisted.settings.strips}
              stepButtonsEnabled={stepButtonsEnabled}
              highContrast={persisted.settings.highContrast}
              reducedMotion={persisted.settings.reducedMotion}
              particles={particles}
              cancelToken={cancelToken}
              onGoHome={() => {
                bumpCancelToken();
                dispatch({ type: 'goHome' });
              }}
              onPause={() => {
                bumpCancelToken();
                dispatch({ type: 'pause' });
              }}
              onMoveBob={handleMoveBob}
              onMovePair={handleMovePair}
            />
          )}

          {/* Modals */}
          <PauseModal
            visible={gameState.status === 'paused' && overlay === 'none'}
            palette={palette}
            isTutorial={gameState.resumeStatus === 'tutorial'}
            elapsed={gameState.elapsed}
            clears={gameState.clears}
            reducedMotion={persisted.settings.reducedMotion}
            onResume={() => {
              lastFrameMsRef.current = null;
              dispatch({ type: 'resume' });
            }}
            onOpenSettings={() => {
              setReturnToPauseOnSettingsClose(true);
              setOverlay('settings');
            }}
            onRestart={() => {
              if (gameState.resumeStatus === 'tutorial') {
                startTutorial();
              } else {
                startNewRun(gameState.mode, true);
              }
            }}
            onGoHome={() => {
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
            onRetry={() => startNewRun(gameState.mode, true)}
            onGoHome={() => dispatch({ type: 'goHome' })}
          />

          <LessonCompleteModal
            visible={gameState.status === 'lessonDone' && overlay === 'none'}
            palette={palette}
            reducedMotion={persisted.settings.reducedMotion}
            onPlayNormal={() => {
              handleSelectMode('normal');
              startNewRun('normal', false);
            }}
            onGoHome={() => dispatch({ type: 'goHome' })}
          />

          <SettingsModal
            visible={overlay === 'settings'}
            palette={palette}
            settings={persisted.settings}
            stepButtonsEnabled={stepButtonsEnabled}
            storageError={storageError}
            onToggleSetting={handleToggleSetting}
            onToggleStepButtons={setStepButtonsEnabled}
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

          {/* Non-blocking status toast */}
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
