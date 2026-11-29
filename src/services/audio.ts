import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';

export type SoundKind = 'start' | 'align' | 'clear' | 'perfect' | 'miss' | 'ropeTick';

const SOUND_SOURCES: Record<SoundKind, number> = {
  start: require('../../assets/audio/start.wav') as number,
  align: require('../../assets/audio/align.wav') as number,
  clear: require('../../assets/audio/clear.wav') as number,
  perfect: require('../../assets/audio/perfect.wav') as number,
  miss: require('../../assets/audio/miss.wav') as number,
  ropeTick: require('../../assets/audio/rope-tick.wav') as number,
};

const ROPE_TICK_THROTTLE_MS = 105;

export class SoundService {
  private players: Partial<Record<SoundKind, AudioPlayer>> = {};
  private enabled = true;
  private initialized = false;
  private disposed = false;
  private lastRopeTickMs = 0;

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  async init(): Promise<void> {
    if (this.initialized || this.disposed) {
      return;
    }
    this.initialized = true;
    try {
      await setAudioModeAsync({
        playsInSilentMode: false,
        shouldPlayInBackground: false,
        allowsRecording: false,
      });
    } catch {
      // Non-fatal on environments without audio focus support.
    }

    (Object.keys(SOUND_SOURCES) as SoundKind[]).forEach((kind) => {
      try {
        const player = createAudioPlayer(SOUND_SOURCES[kind]);
        player.loop = false;
        this.players[kind] = player;
      } catch {
        // Ignore individual player failure; playback degrades silently.
      }
    });
  }

  play(kind: SoundKind, nowMs: number = Date.now()): void {
    if (!this.enabled || this.disposed) {
      return;
    }
    if (kind === 'ropeTick') {
      if (nowMs - this.lastRopeTickMs < ROPE_TICK_THROTTLE_MS) {
        return;
      }
      this.lastRopeTickMs = nowMs;
    }

    if (!this.initialized) {
      void this.init().then(() => this.triggerPlayer(kind));
      return;
    }
    this.triggerPlayer(kind);
  }

  private triggerPlayer(kind: SoundKind): void {
    if (this.disposed || !this.enabled) {
      return;
    }
    const player = this.players[kind];
    if (!player) {
      return;
    }
    try {
      void player.seekTo(0).catch(() => {});
      player.play();
    } catch {
      // Never interrupt gameplay for audio playback failures.
    }
  }

  dispose(): void {
    this.disposed = true;
    (Object.values(this.players) as (AudioPlayer | undefined)[]).forEach((player) => {
      try {
        player?.remove();
      } catch {
        // Ignore release errors during teardown.
      }
    });
    this.players = {};
  }
}
