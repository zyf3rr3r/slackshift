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

export type MusicContext = 'home' | 'playing' | 'paused' | 'over';

export interface PlayOptions {
  readonly combo?: number;
  readonly nowMs?: number;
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

const BGM_SOURCE = require('../../assets/audio/bgm-loop.wav') as number;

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

const MUSIC_VOLUME: Record<MusicContext, number> = {
  home: 0.22,
  playing: 0.42,
  paused: 0.18,
  over: 0.2,
};

const ROPE_TICK_THROTTLE_MS = 95;
const URGENT_TICK_THROTTLE_MS = 420;

interface PooledVoice {
  readonly player: AudioPlayer;
  hasPlayed: boolean;
}

export class SoundService {
  private pools: Partial<Record<SoundKind, PooledVoice[]>> = {};
  private poolCursor: Partial<Record<SoundKind, number>> = {};
  private bgmPlayer: AudioPlayer | null = null;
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
    this.musicEnabled = enabled;
    this.syncBgm();
  }

  setMusicContext(context: MusicContext): void {
    this.musicContext = context;
    this.syncBgm();
  }

  setAppActive(active: boolean): void {
    this.appActive = active;
    this.syncBgm();
  }

  unlockFromGesture(): void {
    if (this.disposed) {
      return;
    }
    if (!this.initialized) {
      void this.init().then(() => this.syncBgm());
      return;
    }
    this.syncBgm();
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

      try {
        const bgm = createAudioPlayer(BGM_SOURCE, {
          keepAudioSessionActive: false,
        });
        bgm.loop = true;
        bgm.volume = MUSIC_VOLUME[this.musicContext];
        this.bgmPlayer = bgm;
      } catch {
        this.bgmPlayer = null;
      }

      this.initialized = true;
      this.syncBgm();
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
        this.syncBgm();
      });
      return;
    }

    this.triggerPoolVoice(kind, combo);
    this.syncBgm();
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

  private syncBgm(): void {
    const bgm = this.bgmPlayer;
    if (!bgm || this.disposed) {
      return;
    }
    try {
      const shouldPlay = this.musicEnabled && this.appActive;
      bgm.volume = MUSIC_VOLUME[this.musicContext];
      if (shouldPlay) {
        if (!bgm.playing) {
          bgm.play();
        }
      } else if (bgm.playing) {
        bgm.pause();
      }
    } catch {
      // Non-fatal if OS rejects focus temporarily.
    }
  }

  dispose(): void {
    this.disposed = true;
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

    if (this.bgmPlayer) {
      try {
        this.bgmPlayer.remove();
      } catch {
        // Ignore release errors during teardown.
      }
      this.bgmPlayer = null;
    }
  }
}
