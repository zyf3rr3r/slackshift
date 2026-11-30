import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';

export type SoundKind =
  | 'start'
  | 'align'
  | 'clear'
  | 'perfect'
  | 'miss'
  | 'ropeTick'
  | 'button'
  | 'tickUrgent'
  | 'gameOver'
  | 'newBest';

export type BgmTrack = 'menu' | 'play';
export type MusicContext = 'home' | 'playing' | 'paused' | 'over';

export interface PlayOptions {
  readonly combo?: number;
  readonly nowMs?: number;
}

export interface MusicContextOptions {
  readonly restart?: boolean;
}

const SOUND_SOURCES: Record<SoundKind, number> = {
  start: require('../../assets/audio/start.wav') as number,
  align: require('../../assets/audio/align.wav') as number,
  clear: require('../../assets/audio/clear.wav') as number,
  perfect: require('../../assets/audio/perfect.wav') as number,
  miss: require('../../assets/audio/miss.wav') as number,
  ropeTick: require('../../assets/audio/rope-tick.wav') as number,
  button: require('../../assets/audio/button.wav') as number,
  tickUrgent: require('../../assets/audio/tick-urgent.wav') as number,
  gameOver: require('../../assets/audio/game-over.wav') as number,
  newBest: require('../../assets/audio/new-best.wav') as number,
};

const BGM_SOURCES: Record<BgmTrack, number> = {
  menu: require('../../assets/audio/bgm-menu.wav') as number,
  play: require('../../assets/audio/bgm-play.wav') as number,
};

const POOL_SIZE: Record<SoundKind, number> = {
  start: 1,
  align: 2,
  clear: 2,
  perfect: 2,
  miss: 1,
  ropeTick: 2,
  button: 2,
  tickUrgent: 2,
  gameOver: 1,
  newBest: 1,
};

const TRACK_VOLUME: Record<BgmTrack, number> = {
  menu: 0.34,
  play: 0.42,
};

const ROPE_TICK_THROTTLE_MS = 95;
const URGENT_TICK_THROTTLE_MS = 420;

interface PooledVoice {
  readonly player: AudioPlayer;
  hasPlayed: boolean;
}

function desiredTrackForContext(context: MusicContext): BgmTrack | null {
  if (context === 'home') return 'menu';
  if (context === 'playing') return 'play';
  return null;
}

export class SoundService {
  private pools: Partial<Record<SoundKind, PooledVoice[]>> = {};
  private poolCursor: Partial<Record<SoundKind, number>> = {};
  private bgmPlayers: Record<BgmTrack, AudioPlayer | null> = { menu: null, play: null };
  private activeTrack: BgmTrack | null = null;
  private bgmSeq = 0;
  private pendingMusicRestart = true;
  private sfxEnabled = true;
  private musicEnabled = true;
  private musicContext: MusicContext = 'home';
  private appActive = true;
  private initialized = false;
  private initializing: Promise<void> | null = null;
  private disposed = false;
  private lastRopeTickMs = 0;
  private lastUrgentTickMs = 0;

  setEnabled(enabled: boolean): void {
    this.sfxEnabled = enabled;
  }

  setMusicEnabled(enabled: boolean): void {
    if (this.musicEnabled === enabled) {
      return;
    }
    this.musicEnabled = enabled;
    if (enabled) {
      this.pendingMusicRestart = true;
    }
    this.syncBgm(enabled);
  }

  setMusicContext(context: MusicContext, options?: MusicContextOptions): void {
    const contextChanged = this.musicContext !== context;
    const restart = options?.restart === true;
    this.musicContext = context;
    if (restart) {
      this.pendingMusicRestart = true;
    }
    if (!contextChanged && !restart) {
      return;
    }
    this.syncBgm(restart);
  }

  restartMusic(context?: MusicContext): void {
    if (context) {
      this.musicContext = context;
    }
    this.pendingMusicRestart = true;
    if (!this.initialized) {
      void this.init();
      return;
    }
    this.syncBgm(true);
  }

  setAppActive(active: boolean): void {
    if (this.appActive === active) {
      return;
    }
    this.appActive = active;
    this.syncBgm(false);
  }

  unlockFromGesture(): void {
    if (this.disposed) {
      return;
    }
    if (!this.initialized) {
      void this.init().then(() => {
        if (!this.disposed && this.musicEnabled && this.appActive) {
          this.syncBgm(this.pendingMusicRestart);
        }
      });
      return;
    }
    this.syncBgm(false);
  }

  async init(): Promise<void> {
    if (this.initialized || this.disposed) {
      return;
    }
    if (this.initializing) {
      return this.initializing;
    }

    this.initializing = (async () => {
      try {
        await setAudioModeAsync({
          playsInSilentMode: true,
          interruptionMode: 'mixWithOthers',
          shouldPlayInBackground: false,
          allowsRecording: false,
          shouldRouteThroughEarpiece: false,
        });
      } catch {
        // Non-fatal on environments without audio focus support.
      }

      if (this.disposed) {
        return;
      }

      (Object.keys(SOUND_SOURCES) as SoundKind[]).forEach((kind) => {
        const count = POOL_SIZE[kind];
        const voices: PooledVoice[] = [];
        for (let i = 0; i < count; i++) {
          try {
            const player = createAudioPlayer(SOUND_SOURCES[kind], {
              keepAudioSessionActive: false,
            });
            player.loop = false;
            player.volume = kind === 'ropeTick' ? 0.72 : 0.92;
            voices.push({ player, hasPlayed: false });
          } catch {
            // Individual voice creation failures degrade safely.
          }
        }
        if (voices.length > 0) {
          this.pools[kind] = voices;
          this.poolCursor[kind] = 0;
        }
      });

      (['menu', 'play'] as BgmTrack[]).forEach((track) => {
        try {
          const player = createAudioPlayer(BGM_SOURCES[track], {
            keepAudioSessionActive: false,
          });
          player.loop = true;
          player.volume = TRACK_VOLUME[track];
          this.bgmPlayers[track] = player;
        } catch {
          this.bgmPlayers[track] = null;
        }
      });

      this.initialized = true;
      const shouldForceRestart = this.pendingMusicRestart;
      this.pendingMusicRestart = false;
      this.syncBgm(shouldForceRestart);
    })();

    return this.initializing;
  }

  play(kind: SoundKind, options?: PlayOptions | number): void {
    if (!this.sfxEnabled || this.disposed) {
      return;
    }
    const nowMs = typeof options === 'number' ? options : (options?.nowMs ?? Date.now());
    const combo = typeof options === 'number' ? 1 : (options?.combo ?? 1);

    if (kind === 'ropeTick') {
      if (nowMs - this.lastRopeTickMs < ROPE_TICK_THROTTLE_MS) {
        return;
      }
      this.lastRopeTickMs = nowMs;
    } else if (kind === 'tickUrgent') {
      if (nowMs - this.lastUrgentTickMs < URGENT_TICK_THROTTLE_MS) {
        return;
      }
      this.lastUrgentTickMs = nowMs;
    }

    if (!this.initialized) {
      void this.init().then(() => {
        this.triggerPoolVoice(kind, combo);
      });
      return;
    }

    this.triggerPoolVoice(kind, combo);
  }

  private triggerPoolVoice(kind: SoundKind, combo: number): void {
    if (this.disposed || !this.sfxEnabled) {
      return;
    }
    const voices = this.pools[kind];
    if (!voices || voices.length === 0) {
      return;
    }

    const idx = this.poolCursor[kind] ?? 0;
    const voice = voices[idx % voices.length];
    this.poolCursor[kind] = (idx + 1) % voices.length;
    if (!voice) {
      return;
    }

    const { player } = voice;
    const rate =
      kind === 'clear' || kind === 'perfect'
        ? Math.min(1.45, 1 + Math.max(0, combo - 1) * 0.045)
        : 1.0;

    const startPlayback = () => {
      if (this.disposed || !this.sfxEnabled) {
        return;
      }
      try {
        player.shouldCorrectPitch = false;
        player.setPlaybackRate(rate);
        player.play();
        voice.hasPlayed = true;
      } catch {
        // Never interrupt gameplay for audio playback failures.
      }
    };

    if (!voice.hasPlayed) {
      startPlayback();
      return;
    }

    void player
      .seekTo(0)
      .then(startPlayback)
      .catch(startPlayback);
  }

  private stopAndRewindTrack(track: BgmTrack): void {
    const player = this.bgmPlayers[track];
    if (!player) {
      return;
    }
    try {
      if (player.playing) {
        player.pause();
      }
      void player.seekTo(0).catch(() => {});
    } catch {
      // Non-fatal if OS rejects focus temporarily.
    }
  }

  private syncBgm(forceRestart: boolean): void {
    if (!this.initialized || this.disposed) {
      return;
    }

    const target =
      this.musicEnabled && this.appActive ? desiredTrackForContext(this.musicContext) : null;

    this.pendingMusicRestart = false;

    if (!target) {
      this.bgmSeq += 1;
      this.activeTrack = null;
      this.stopAndRewindTrack('menu');
      this.stopAndRewindTrack('play');
      return;
    }

    const other: BgmTrack = target === 'menu' ? 'play' : 'menu';
    this.stopAndRewindTrack(other);

    const player = this.bgmPlayers[target];
    if (!player) {
      this.activeTrack = null;
      return;
    }

    const needsRestart = forceRestart || this.activeTrack !== target;
    this.activeTrack = target;

    if (!needsRestart) {
      try {
        player.volume = TRACK_VOLUME[target];
        if (!player.playing) {
          player.play();
        }
      } catch {
        // Non-fatal if OS rejects focus temporarily.
      }
      return;
    }

    const seq = ++this.bgmSeq;
    try {
      if (player.playing) {
        player.pause();
      }
      const begin = () => {
        if (this.disposed || seq !== this.bgmSeq) {
          return;
        }
        if (!this.musicEnabled || !this.appActive || desiredTrackForContext(this.musicContext) !== target) {
          return;
        }
        try {
          player.volume = TRACK_VOLUME[target];
          player.play();
        } catch {
          // Non-fatal if OS rejects focus temporarily.
        }
      };

      void player
        .seekTo(0)
        .then(begin)
        .catch(begin);
    } catch {
      // Non-fatal if OS rejects focus temporarily.
    }
  }

  dispose(): void {
    this.disposed = true;
    this.bgmSeq += 1;
    this.activeTrack = null;

    Object.values(this.pools).forEach((voices) => {
      voices?.forEach((voice) => {
        try {
          voice.player.remove();
        } catch {
          // Ignore release errors during teardown.
        }
      });
    });
    this.pools = {};
    this.poolCursor = {};

    (['menu', 'play'] as BgmTrack[]).forEach((track) => {
      const player = this.bgmPlayers[track];
      if (player) {
        try {
          player.remove();
        } catch {
          // Ignore release errors during teardown.
        }
        this.bgmPlayers[track] = null;
      }
    });
  }
}
