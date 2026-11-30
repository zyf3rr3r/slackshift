import AsyncStorage from '@react-native-async-storage/async-storage';
import { formatDuration, type Mode } from '../engine';
import { isThemeId, type ThemeId } from '../theme';
import {
  maxPossibleScoreForClears,
  type FirebaseSession,
  type LeaderboardEntry,
  type PendingLeaderboardSubmission,
} from './leaderboard';

export const STORAGE_KEY = 'slackshift.native.v1';
export const SECURE_SESSION_KEY = 'slackshift.firebase.session.v1';
export const STORAGE_SCHEMA_VERSION = 2;

export interface UserSettings {
  readonly theme: ThemeId;
  readonly sound: boolean;
  readonly music: boolean;
  readonly haptics: boolean;
  readonly reducedMotion: boolean;
  readonly highContrast: boolean;
  readonly strips: boolean;
  readonly mode: Mode;
}

export interface PlayerProfile {
  readonly handle: string;
  readonly leaderboardOptIn: boolean;
  readonly tutorialCompleted: boolean;
  readonly globalPromptAnswered: boolean;
  readonly inviteCode: string;
  readonly redeemedInviteCode: string;
  readonly verifiedReferralsCount: number;
  readonly revivesConsumed: number;
}

export function getAvailableRevives(profile: PlayerProfile): number {
  const earned =
    Math.min(20, Math.max(0, Math.floor(profile.verifiedReferralsCount))) +
    (profile.redeemedInviteCode ? 1 : 0);
  const used = Math.max(0, Math.floor(profile.revivesConsumed));
  return Math.max(0, earned - used);
}

export interface CachedLeaderboard {
  readonly fetchedAtMs: number;
  readonly entries: readonly LeaderboardEntry[];
}

export interface LocalRecords {
  readonly runs: number;
  readonly retries: number;
  readonly activeSeconds: number;
  readonly clears: number;
  readonly misses: number;
  readonly longestRunSeconds: number;
  readonly best: {
    readonly normal: number;
    readonly expert: number;
    readonly practice: number;
  };
}

export interface RunCheckpoint {
  readonly runId: number;
  readonly mode: Mode;
  readonly score: number;
  readonly clears: number;
  readonly misses: number;
  readonly elapsed: number;
}

export interface PersistedData {
  readonly schemaVersion: number;
  readonly settings: UserSettings;
  readonly records: LocalRecords;
  readonly pendingCheckpoint: RunCheckpoint | null;
  readonly profile: PlayerProfile;
  readonly firebaseSession: FirebaseSession | null;
  readonly pendingSubmissions: Record<Mode, PendingLeaderboardSubmission | null>;
  readonly leaderboardCache: Record<Mode, CachedLeaderboard | null>;
}

export interface KeyValueStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

export interface SecureStoreAdapter {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  deleteItem(key: string): Promise<void>;
}

export interface StorageLoadResult {
  readonly data: PersistedData;
  readonly recoveredFromCorruption: boolean;
  readonly recoveredCheckpoint: boolean;
  readonly error: string | null;
}

export function createExpoSecureSessionStore(): SecureStoreAdapter {
  const getModule = async () => {
    try {
      return await import('expo-secure-store');
    } catch {
      return null;
    }
  };

  return {
    async getItem(key: string): Promise<string | null> {
      const mod = await getModule();
      if (!mod || !(await mod.isAvailableAsync())) {
        return null;
      }
      try {
        return await mod.getItemAsync(key);
      } catch {
        return null;
      }
    },
    async setItem(key: string, value: string): Promise<void> {
      const mod = await getModule();
      if (!mod || !(await mod.isAvailableAsync())) {
        return;
      }
      await mod.setItemAsync(key, value, {
        keychainAccessible: mod.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      });
    },
    async deleteItem(key: string): Promise<void> {
      const mod = await getModule();
      if (!mod || !(await mod.isAvailableAsync())) {
        return;
      }
      await mod.deleteItemAsync(key);
    },
  };
}

export function createDefaultSettings(osReducedMotion: boolean = false): UserSettings {
  return {
    theme: 'workshop',
    sound: true,
    music: true,
    haptics: true,
    reducedMotion: osReducedMotion,
    highContrast: false,
    strips: true,
    mode: 'normal',
  };
}

export function createEmptyRecords(): LocalRecords {
  return {
    runs: 0,
    retries: 0,
    activeSeconds: 0,
    clears: 0,
    misses: 0,
    longestRunSeconds: 0,
    best: {
      normal: 0,
      expert: 0,
      practice: 0,
    },
  };
}

export function createDefaultProfile(): PlayerProfile {
  return {
    handle: '',
    leaderboardOptIn: true,
    tutorialCompleted: false,
    globalPromptAnswered: false,
    inviteCode: '',
    redeemedInviteCode: '',
    verifiedReferralsCount: 0,
    revivesConsumed: 0,
  };
}

export function createEmptyPendingSubmissions(): Record<Mode, PendingLeaderboardSubmission | null> {
  return {
    normal: null,
    expert: null,
    practice: null,
  };
}

export function createEmptyLeaderboardCache(): Record<Mode, CachedLeaderboard | null> {
  return {
    normal: null,
    expert: null,
    practice: null,
  };
}

export function createDefaultPersistedData(osReducedMotion: boolean = false): PersistedData {
  return {
    schemaVersion: STORAGE_SCHEMA_VERSION,
    settings: createDefaultSettings(osReducedMotion),
    records: createEmptyRecords(),
    pendingCheckpoint: null,
    profile: createDefaultProfile(),
    firebaseSession: null,
    pendingSubmissions: createEmptyPendingSubmissions(),
    leaderboardCache: createEmptyLeaderboardCache(),
  };
}

function isMode(value: unknown): value is Mode {
  return value === 'normal' || value === 'expert' || value === 'practice';
}

function safeNonNegativeInt(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return Math.floor(value);
}

function safeNonNegativeFloat(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return 0;
  }
  return value;
}

function safeBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function validateCheckpoint(raw: unknown): RunCheckpoint | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (!isMode(obj.mode)) {
    return null;
  }
  return {
    runId: safeNonNegativeInt(obj.runId),
    mode: obj.mode,
    score: safeNonNegativeInt(obj.score),
    clears: safeNonNegativeInt(obj.clears),
    misses: safeNonNegativeInt(obj.misses),
    elapsed: safeNonNegativeFloat(obj.elapsed),
  };
}

function validateFirebaseSession(raw: unknown): FirebaseSession | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (
    typeof obj.uid !== 'string' ||
    typeof obj.idToken !== 'string' ||
    typeof obj.refreshToken !== 'string' ||
    typeof obj.expiresAtMs !== 'number' ||
    !Number.isFinite(obj.expiresAtMs) ||
    !obj.uid ||
    !obj.refreshToken
  ) {
    return null;
  }
  return {
    uid: obj.uid,
    idToken: obj.idToken,
    refreshToken: obj.refreshToken,
    expiresAtMs: obj.expiresAtMs,
  };
}

function validateSubmission(raw: unknown, expectedMode: Mode): PendingLeaderboardSubmission | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (obj.mode !== expectedMode || typeof obj.handle !== 'string' || !obj.handle.trim()) {
    return null;
  }
  const clears = safeNonNegativeInt(obj.clears);
  const score = safeNonNegativeInt(obj.score);
  if (score > maxPossibleScoreForClears(clears)) {
    return null;
  }
  return {
    mode: expectedMode,
    handle: obj.handle.trim().slice(0, 16),
    score,
    clears,
    misses: safeNonNegativeInt(obj.misses),
    accuracy: Math.min(100, safeNonNegativeInt(obj.accuracy)),
    elapsedSeconds: safeNonNegativeFloat(obj.elapsedSeconds),
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : '',
  };
}

function validateEntry(raw: unknown, expectedMode: Mode): LeaderboardEntry | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.uid !== 'string' || !obj.uid || typeof obj.handle !== 'string' || obj.mode !== expectedMode) {
    return null;
  }
  const clears = safeNonNegativeInt(obj.clears);
  const score = safeNonNegativeInt(obj.score);
  if (score > maxPossibleScoreForClears(clears)) {
    return null;
  }
  return {
    uid: obj.uid,
    handle: obj.handle,
    mode: expectedMode,
    score,
    clears,
    misses: safeNonNegativeInt(obj.misses),
    accuracy: Math.min(100, safeNonNegativeInt(obj.accuracy)),
    elapsedSeconds: safeNonNegativeFloat(obj.elapsedSeconds),
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : '',
  };
}

function validateCachedLeaderboard(raw: unknown, expectedMode: Mode): CachedLeaderboard | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.fetchedAtMs !== 'number' || !Number.isFinite(obj.fetchedAtMs) || !Array.isArray(obj.entries)) {
    return null;
  }
  const entries: LeaderboardEntry[] = [];
  for (const item of obj.entries) {
    const valid = validateEntry(item, expectedMode);
    if (valid) {
      entries.push(valid);
    }
  }
  return {
    fetchedAtMs: obj.fetchedAtMs,
    entries,
  };
}

export function applyRunToRecords(
  records: LocalRecords,
  run: {
    readonly mode: Mode;
    readonly score: number;
    readonly clears: number;
    readonly misses: number;
    readonly elapsed: number;
  },
): LocalRecords {
  const safeScore = safeNonNegativeInt(run.score);
  const safeClears = safeNonNegativeInt(run.clears);
  const safeMisses = safeNonNegativeInt(run.misses);
  const safeElapsed = safeNonNegativeFloat(run.elapsed);

  return {
    runs: records.runs,
    retries: records.retries,
    activeSeconds: records.activeSeconds + safeElapsed,
    clears: records.clears + safeClears,
    misses: records.misses + safeMisses,
    longestRunSeconds: Math.max(records.longestRunSeconds, safeElapsed),
    best: {
      ...records.best,
      [run.mode]: Math.max(records.best[run.mode], safeScore),
    },
  };
}

export function validatePersistedData(
  raw: unknown,
  osReducedMotion: boolean = false,
): { readonly data: PersistedData; readonly repaired: boolean } {
  const defaults = createDefaultPersistedData(osReducedMotion);
  if (!raw || typeof raw !== 'object') {
    return { data: defaults, repaired: true };
  }

  const obj = raw as Record<string, unknown>;
  const isV1Migration = obj.schemaVersion === 1;
  let repaired = obj.schemaVersion !== STORAGE_SCHEMA_VERSION && !isV1Migration;

  const rawSettings =
    obj.settings && typeof obj.settings === 'object'
      ? (obj.settings as Record<string, unknown>)
      : null;

  if (!rawSettings) {
    repaired = true;
  }

  const settings: UserSettings = {
    theme: isThemeId(rawSettings?.theme) ? rawSettings.theme : defaults.settings.theme,
    sound: safeBoolean(rawSettings?.sound, defaults.settings.sound),
    music: safeBoolean(rawSettings?.music, defaults.settings.music),
    haptics: safeBoolean(rawSettings?.haptics, defaults.settings.haptics),
    reducedMotion: safeBoolean(rawSettings?.reducedMotion, defaults.settings.reducedMotion),
    highContrast: safeBoolean(rawSettings?.highContrast, defaults.settings.highContrast),
    strips: safeBoolean(rawSettings?.strips, defaults.settings.strips),
    mode: isMode(rawSettings?.mode) ? rawSettings.mode : defaults.settings.mode,
  };

  if (
    rawSettings &&
    (!isThemeId(rawSettings.theme) || !isMode(rawSettings.mode))
  ) {
    repaired = true;
  }

  const rawRecords =
    obj.records && typeof obj.records === 'object'
      ? (obj.records as Record<string, unknown>)
      : null;

  if (!rawRecords) {
    repaired = true;
  }

  const rawBest =
    rawRecords?.best && typeof rawRecords.best === 'object'
      ? (rawRecords.best as Record<string, unknown>)
      : null;

  const records: LocalRecords = {
    runs: safeNonNegativeInt(rawRecords?.runs),
    retries: safeNonNegativeInt(rawRecords?.retries),
    activeSeconds: safeNonNegativeFloat(rawRecords?.activeSeconds),
    clears: safeNonNegativeInt(rawRecords?.clears),
    misses: safeNonNegativeInt(rawRecords?.misses),
    longestRunSeconds: safeNonNegativeFloat(rawRecords?.longestRunSeconds),
    best: {
      normal: safeNonNegativeInt(rawBest?.normal),
      expert: safeNonNegativeInt(rawBest?.expert),
      practice: safeNonNegativeInt(rawBest?.practice),
    },
  };

  const pendingCheckpoint = validateCheckpoint(obj.pendingCheckpoint);

  const rawProfile =
    obj.profile && typeof obj.profile === 'object'
      ? (obj.profile as Record<string, unknown>)
      : null;
  const loadedHandle =
    typeof rawProfile?.handle === 'string' ? rawProfile.handle.trim().slice(0, 16) : '';
  const rawInviteCode =
    typeof rawProfile?.inviteCode === 'string'
      ? rawProfile.inviteCode.trim().toUpperCase().slice(0, 6)
      : '';
  const rawRedeemed =
    typeof rawProfile?.redeemedInviteCode === 'string'
      ? rawProfile.redeemedInviteCode.trim().toUpperCase().slice(0, 6)
      : '';
  const profile: PlayerProfile = {
    handle: loadedHandle,
    leaderboardOptIn: safeBoolean(rawProfile?.leaderboardOptIn, true),
    tutorialCompleted: safeBoolean(rawProfile?.tutorialCompleted, records.runs > 0),
    globalPromptAnswered: safeBoolean(
      rawProfile?.globalPromptAnswered,
      loadedHandle.length >= 3,
    ),
    inviteCode: /^[A-Z2-9]{6}$/.test(rawInviteCode) ? rawInviteCode : '',
    redeemedInviteCode: /^[A-Z2-9]{6}$/.test(rawRedeemed) ? rawRedeemed : '',
    verifiedReferralsCount: Math.min(20, safeNonNegativeInt(rawProfile?.verifiedReferralsCount)),
    revivesConsumed: safeNonNegativeInt(rawProfile?.revivesConsumed),
  };

  const firebaseSession = validateFirebaseSession(obj.firebaseSession);

  const rawPending =
    obj.pendingSubmissions && typeof obj.pendingSubmissions === 'object'
      ? (obj.pendingSubmissions as Record<string, unknown>)
      : null;
  const pendingSubmissions: Record<Mode, PendingLeaderboardSubmission | null> = {
    normal: validateSubmission(rawPending?.normal, 'normal'),
    expert: validateSubmission(rawPending?.expert, 'expert'),
    practice: validateSubmission(rawPending?.practice, 'practice'),
  };

  const rawCache =
    obj.leaderboardCache && typeof obj.leaderboardCache === 'object'
      ? (obj.leaderboardCache as Record<string, unknown>)
      : null;
  const leaderboardCache: Record<Mode, CachedLeaderboard | null> = {
    normal: validateCachedLeaderboard(rawCache?.normal, 'normal'),
    expert: validateCachedLeaderboard(rawCache?.expert, 'expert'),
    practice: validateCachedLeaderboard(rawCache?.practice, 'practice'),
  };

  return {
    data: {
      schemaVersion: STORAGE_SCHEMA_VERSION,
      settings,
      records,
      pendingCheckpoint,
      profile,
      firebaseSession,
      pendingSubmissions,
      leaderboardCache,
    },
    repaired,
  };
}

export function formatPlaytestLog(records: LocalRecords): string {
  const bestScore = Math.max(records.best.normal, records.best.expert, records.best.practice);
  return (
    `SLACKSHIFT Native — ${formatDuration(records.activeSeconds)} active, ` +
    `${records.runs} runs, ${records.retries} retries, ` +
    `${records.clears} clears, ${records.misses} misses, ` +
    `best ${bestScore}`
  );
}

/**
 * Serialized local storage repository with v1->v2 migration, Keystore/SecureStore
 * isolation for Firebase auth sessions, crash-resilient checkpoint recovery,
 * offline leaderboard queue, and sanitized error reporting.
 */
export class SlackshiftStorage {
  private readonly store: KeyValueStore;
  private readonly secureStore: SecureStoreAdapter;
  private writeChain: Promise<void> = Promise.resolve();
  private committedRunIds = new Set<number>();
  private lastWriteError: string | null = null;

  constructor(
    store: KeyValueStore = AsyncStorage,
    secureStore: SecureStoreAdapter = createExpoSecureSessionStore(),
  ) {
    this.store = store;
    this.secureStore = secureStore;
  }

  getLastWriteError(): string | null {
    return this.lastWriteError;
  }

  private async readSecureSession(): Promise<FirebaseSession | null> {
    try {
      const raw = await this.secureStore.getItem(SECURE_SESSION_KEY);
      if (!raw) {
        return null;
      }
      return validateFirebaseSession(JSON.parse(raw));
    } catch {
      return null;
    }
  }

  async load(osReducedMotion: boolean = false): Promise<StorageLoadResult> {
    try {
      const secureSession = await this.readSecureSession();
      const raw = await this.store.getItem(STORAGE_KEY);
      if (raw === null) {
        return {
          data: {
            ...createDefaultPersistedData(osReducedMotion),
            firebaseSession: secureSession,
          },
          recoveredFromCorruption: false,
          recoveredCheckpoint: false,
          error: null,
        };
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(raw);
      } catch {
        return {
          data: {
            ...createDefaultPersistedData(osReducedMotion),
            firebaseSession: secureSession,
          },
          recoveredFromCorruption: true,
          recoveredCheckpoint: false,
          error: 'Saved data was unreadable and has been reset to defaults.',
        };
      }

      const validated = validatePersistedData(parsed, osReducedMotion);
      const legacySession = validated.data.firebaseSession;
      let data: PersistedData = {
        ...validated.data,
        firebaseSession: secureSession ?? legacySession,
      };
      let recoveredCheckpoint = false;

      if (data.pendingCheckpoint) {
        const mergedRecords = applyRunToRecords(data.records, data.pendingCheckpoint);
        data = {
          ...data,
          records: mergedRecords,
          pendingCheckpoint: null,
        };
        recoveredCheckpoint = true;
      }

      // Scrub any legacy plaintext session tokens from AsyncStorage into SecureStore
      if (recoveredCheckpoint || legacySession !== null) {
        await this.save(data);
      }

      return {
        data,
        recoveredFromCorruption: validated.repaired,
        recoveredCheckpoint,
        error: null,
      };
    } catch {
      return {
        data: createDefaultPersistedData(osReducedMotion),
        recoveredFromCorruption: false,
        recoveredCheckpoint: false,
        error: 'Unable to read local storage. Using default settings.',
      };
    }
  }

  save(data: PersistedData): Promise<boolean> {
    let ok = true;
    const publicPayload = JSON.stringify({
      ...data,
      firebaseSession: null,
      schemaVersion: STORAGE_SCHEMA_VERSION,
    });
    const session = data.firebaseSession;

    this.writeChain = this.writeChain
      .then(async () => {
        await this.store.setItem(STORAGE_KEY, publicPayload);
        if (session) {
          await this.secureStore.setItem(SECURE_SESSION_KEY, JSON.stringify(session));
        } else {
          await this.secureStore.deleteItem(SECURE_SESSION_KEY);
        }
        this.lastWriteError = null;
      })
      .catch(() => {
        ok = false;
        this.lastWriteError = 'Unable to save local data on this device.';
      });

    return this.writeChain.then(() => ok);
  }

  recordRunStarted(data: PersistedData, isRetry: boolean): PersistedData {
    return {
      ...data,
      records: {
        ...data.records,
        runs: data.records.runs + 1,
        retries: data.records.retries + (isRetry ? 1 : 0),
      },
    };
  }

  withCheckpoint(data: PersistedData, checkpoint: RunCheckpoint | null): PersistedData {
    return {
      ...data,
      pendingCheckpoint: checkpoint,
    };
  }

  commitRunOnce(
    data: PersistedData,
    run: {
      readonly runId: number;
      readonly mode: Mode;
      readonly score: number;
      readonly clears: number;
      readonly misses: number;
      readonly elapsed: number;
    },
  ): { readonly data: PersistedData; readonly committed: boolean } {
    if (run.runId <= 0 || this.committedRunIds.has(run.runId)) {
      return { data, committed: false };
    }
    this.committedRunIds.add(run.runId);
    return {
      data: {
        ...data,
        records: applyRunToRecords(data.records, run),
        pendingCheckpoint: null,
      },
      committed: true,
    };
  }

  recordRevivedRunDelta(
    data: PersistedData,
    delta: {
      readonly mode: Mode;
      readonly score: number;
      readonly extraClears: number;
      readonly extraMisses: number;
      readonly extraElapsed: number;
    },
  ): PersistedData {
    const safeScore = safeNonNegativeInt(delta.score);
    const safeClears = safeNonNegativeInt(delta.extraClears);
    const safeMisses = safeNonNegativeInt(delta.extraMisses);
    const safeElapsed = safeNonNegativeFloat(delta.extraElapsed);
    const totalRunElapsed = safeNonNegativeFloat(
      data.pendingCheckpoint?.elapsed ?? safeElapsed,
    );

    return {
      ...data,
      records: {
        ...data.records,
        activeSeconds: data.records.activeSeconds + safeElapsed,
        clears: data.records.clears + safeClears,
        misses: data.records.misses + safeMisses,
        longestRunSeconds: Math.max(data.records.longestRunSeconds, totalRunElapsed, safeElapsed),
        best: {
          ...data.records.best,
          [delta.mode]: Math.max(data.records.best[delta.mode], safeScore),
        },
      },
      pendingCheckpoint: null,
    };
  }

  queuePendingSubmission(
    data: PersistedData,
    submission: PendingLeaderboardSubmission,
  ): PersistedData {
    const existing = data.pendingSubmissions[submission.mode];
    if (existing && existing.score > submission.score) {
      return data;
    }
    return {
      ...data,
      pendingSubmissions: {
        ...data.pendingSubmissions,
        [submission.mode]: submission,
      },
    };
  }

  clearPendingSubmission(data: PersistedData, mode: Mode): PersistedData {
    if (data.pendingSubmissions[mode] === null) {
      return data;
    }
    return {
      ...data,
      pendingSubmissions: {
        ...data.pendingSubmissions,
        [mode]: null,
      },
    };
  }

  updateLeaderboardCache(
    data: PersistedData,
    mode: Mode,
    entries: readonly LeaderboardEntry[],
    fetchedAtMs: number = Date.now(),
  ): PersistedData {
    return {
      ...data,
      leaderboardCache: {
        ...data.leaderboardCache,
        [mode]: { fetchedAtMs, entries },
      },
    };
  }

  resetRecordsOnly(data: PersistedData): PersistedData {
    return {
      ...data,
      records: createEmptyRecords(),
      pendingCheckpoint: null,
      pendingSubmissions: createEmptyPendingSubmissions(),
    };
  }
}
