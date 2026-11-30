import { SoundService } from '../src/services/audio';

interface MockAudioPlayer {
  loop: boolean;
  volume: number;
  shouldCorrectPitch: boolean;
  playing: boolean;
  playCount: number;
  pauseCount: number;
  seekCalls: number[];
  removed: boolean;
  play: jest.Mock<void, []>;
  pause: jest.Mock<void, []>;
  seekTo: jest.Mock<Promise<void>, [number]>;
  setPlaybackRate: jest.Mock<void, [number]>;
  remove: jest.Mock<void, []>;
}

const mockAudioState: {
  players: MockAudioPlayer[];
  pendingSeekResolvers: (() => void)[];
  deferSeeks: boolean;
  setAudioModeAsync: jest.Mock<Promise<void>, [unknown]>;
} = {
  players: [],
  pendingSeekResolvers: [],
  deferSeeks: false,
  setAudioModeAsync: jest.fn((_opts: unknown) => Promise.resolve()),
};

jest.mock('expo-audio', () => ({
  createAudioPlayer: jest.fn(() => {
    const player: MockAudioPlayer = {
      loop: false,
      volume: 1,
      shouldCorrectPitch: false,
      playing: false,
      playCount: 0,
      pauseCount: 0,
      seekCalls: [],
      removed: false,
      play: jest.fn(() => {
        player.playing = true;
        player.playCount += 1;
      }),
      pause: jest.fn(() => {
        player.playing = false;
        player.pauseCount += 1;
      }),
      seekTo: jest.fn((sec: number) => {
        player.seekCalls.push(sec);
        if (mockAudioState.deferSeeks) {
          return new Promise<void>((resolve) => {
            mockAudioState.pendingSeekResolvers.push(resolve);
          });
        }
        return Promise.resolve();
      }),
      setPlaybackRate: jest.fn(),
      remove: jest.fn(() => {
        player.removed = true;
        player.playing = false;
      }),
    };
    mockAudioState.players.push(player);
    return player;
  }),
  setAudioModeAsync: (opts: unknown) => mockAudioState.setAudioModeAsync(opts),
}));

async function flushMicrotasks(rounds = 6): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    await Promise.resolve();
  }
}

function getBgmPlayers(): { menu: MockAudioPlayer; play: MockAudioPlayer } {
  const looping = mockAudioState.players.filter((p) => p.loop);
  expect(looping).toHaveLength(2);
  return { menu: looping[0]!, play: looping[1]! };
}

function resetSeekLogs(menu: MockAudioPlayer, play: MockAudioPlayer): void {
  menu.seekCalls.length = 0;
  play.seekCalls.length = 0;
}

describe('SoundService dual BGM tracks and restart-from-beginning behavior', () => {
  beforeEach(() => {
    mockAudioState.players.length = 0;
    mockAudioState.pendingSeekResolvers = [];
    mockAudioState.deferSeeks = false;
    jest.clearAllMocks();
  });

  test('starts menu BGM from 0 on app open and leaves gameplay BGM stopped', async () => {
    const sound = new SoundService();
    await sound.init();
    await flushMicrotasks();

    const { menu, play } = getBgmPlayers();
    expect(mockAudioState.setAudioModeAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        playsInSilentMode: true,
        interruptionMode: 'mixWithOthers',
      }),
    );
    expect(menu.seekCalls).toEqual([0]);
    expect(menu.playCount).toBe(1);
    expect(menu.playing).toBe(true);
    expect(play.playCount).toBe(0);
    expect(play.playing).toBe(false);

    sound.dispose();
  });

  test('switches from menu to gameplay BGM on play, rewinds on pause, and restarts from 0 on resume/restart/home', async () => {
    const sound = new SoundService();
    await sound.init();
    await flushMicrotasks();

    const { menu, play } = getBgmPlayers();

    // Start gameplay: stops & rewinds menu, seeks & plays gameplay from 0
    resetSeekLogs(menu, play);
    sound.restartMusic('playing');
    await flushMicrotasks();
    expect(menu.playing).toBe(false);
    expect(menu.seekCalls).toEqual([0]);
    expect(play.seekCalls).toEqual([0]);
    expect(play.playCount).toBe(1);
    expect(play.playing).toBe(true);

    // Pause: stops & rewinds gameplay to 0
    resetSeekLogs(menu, play);
    sound.setMusicContext('paused');
    await flushMicrotasks();
    expect(play.playing).toBe(false);
    expect(play.seekCalls).toEqual([0]);

    // Resume from pause: seeks gameplay to 0 and restarts from beginning
    resetSeekLogs(menu, play);
    sound.setMusicContext('playing');
    await flushMicrotasks();
    expect(play.seekCalls).toEqual([0]);
    expect(play.playCount).toBe(2);
    expect(play.playing).toBe(true);

    // Explicit restart while playing: pauses, seeks to 0, restarts gameplay from beginning
    resetSeekLogs(menu, play);
    sound.restartMusic('playing');
    await flushMicrotasks();
    expect(play.seekCalls).toEqual([0]);
    expect(play.playCount).toBe(3);
    expect(play.playing).toBe(true);

    // Back to main menu: stops & rewinds gameplay, seeks & restarts menu BGM from 0
    resetSeekLogs(menu, play);
    sound.setMusicContext('home');
    await flushMicrotasks();
    expect(play.playing).toBe(false);
    expect(play.seekCalls).toEqual([0]);
    expect(menu.seekCalls).toEqual([0]);
    expect(menu.playCount).toBe(2);
    expect(menu.playing).toBe(true);

    sound.dispose();
  });

  test('ignores stale async seekTo completions during rapid pause/menu transitions', async () => {
    const sound = new SoundService();
    await sound.init();
    await flushMicrotasks();

    const { menu, play } = getBgmPlayers();

    mockAudioState.deferSeeks = true;
    sound.restartMusic('playing');
    // Immediately pause before play.seekTo(0) resolves
    sound.setMusicContext('paused');

    const resolvers = [...mockAudioState.pendingSeekResolvers];
    mockAudioState.pendingSeekResolvers = [];
    resolvers.forEach((r) => r());
    await flushMicrotasks();

    // Gameplay must NOT start playing from the stale transition
    expect(play.playCount).toBe(0);
    expect(play.playing).toBe(false);
    expect(menu.playing).toBe(false);

    sound.dispose();
  });

  test('music toggle off pauses/rewinds both tracks and toggle on restarts current track from 0', async () => {
    const sound = new SoundService();
    await sound.init();
    await flushMicrotasks();

    const { menu, play } = getBgmPlayers();
    expect(menu.playCount).toBe(1);

    sound.setMusicEnabled(false);
    await flushMicrotasks();
    expect(menu.playing).toBe(false);

    resetSeekLogs(menu, play);
    sound.setMusicEnabled(true);
    await flushMicrotasks();
    expect(menu.playing).toBe(true);
    expect(menu.playCount).toBe(2);
    expect(menu.seekCalls).toEqual([0]);

    sound.dispose();
    expect(menu.removed).toBe(true);
    expect(mockAudioState.players.every((p) => p.removed)).toBe(true);
  });

  test('plays SFX without interrupting or restarting active BGM', async () => {
    const sound = new SoundService();
    await sound.init();
    await flushMicrotasks();

    const { menu } = getBgmPlayers();
    const initialMenuPlays = menu.playCount;

    sound.play('clear', { combo: 3, nowMs: 1000 });
    await flushMicrotasks();

    expect(menu.playCount).toBe(initialMenuPlays);
    const nonLoopingPlayed = mockAudioState.players.filter((p) => !p.loop && p.playCount > 0);
    expect(nonLoopingPlayed).toHaveLength(1);
    expect(nonLoopingPlayed[0]!.setPlaybackRate).toHaveBeenCalledWith(1.09);

    sound.dispose();
  });
});
