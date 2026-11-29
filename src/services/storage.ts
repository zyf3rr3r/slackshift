import AsyncStorage from '@react-native-async-storage/async-storage';
import { formatDuration, type Mode } from '../engine';
import { isThemeId, type ThemeId } from '../theme';

export const STORAGE_KEY = 'slackshift.native.v1';
export const STORAGE_SCHEMA_VERSION = 1;

export interface UserSettings {
  readonly theme: ThemeId;
  readonly sound: boolean;
  readonly haptics: boolean;
  readonly reducedMotion: boolean;
  readonly highContrast: boolean;
  readonly strips: boolean;
  readonly mode: Mode;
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
}

export interface KeyValueStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

export interface StorageLoadResult {
  readonly data: PersistedData;
  readonly recoveredFromCorruption: boolean;
  readonly recoveredCheckpoint: boolean;
  readonly error: string | null;
}

export function createDefaultSettings(osReducedMotion: boolean = false): UserSettings {
  return {
    theme: 'workshop',
    sound: true,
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

export function createDefaultPersistedData(osReducedMotion: boolean = false): PersistedData {
  return {
    schemaVersion: STORAGE_SCHEMA_VERSION,
    settings: createDefaultSettings(osReducedMotion),
    records: createEmptyRecords(),
    pendingCheckpoint: null,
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
  let repaired = obj.schemaVersion !== STORAGE_SCHEMA_VERSION;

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

  return {
    data: {
      schemaVersion: STORAGE_SCHEMA_VERSION,
      settings,
      records,
      pendingCheckpoint,
    },
    repaired,
  };
}

export function formatPlaytestLog(records: LocalRecords): string {
  return (
    `SLACKSHIFT Native — ${formatDuration(records.activeSeconds)} active, ` +
    `${records.runs} runs, ${records.retries} retries, ` +
    `${records.clears} clears, ${records.misses} misses, ` +
    `normal best ${records.best.normal}, expert best ${records.best.expert}, ` +
    `practice best ${records.best.practice}`
  );
}

/**
 * Serialized local storage repository with crash-resilient checkpoint recovery
 * and exactly-once run commit accounting.
 */
export class SlackshiftStorage {
  private readonly store: KeyValueStore;
  private writeChain: Promise<void> = Promise.resolve();
  private committedRunIds = new Set<number>();
  private lastWriteError: string | null = null;

  constructor(store: KeyValueStore = AsyncStorage) {
    this.store = store;
  }

  getLastWriteError(): string | null {
    return this.lastWriteError;
  }

  async load(osReducedMotion: boolean = false): Promise<StorageLoadResult> {
    try {
      const raw = await this.store.getItem(STORAGE_KEY);
      if (raw === null) {
        return {
          data: createDefaultPersistedData(osReducedMotion),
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
          data: createDefaultPersistedData(osReducedMotion),
          recoveredFromCorruption: true,
          recoveredCheckpoint: false,
          error: 'Saved data was unreadable and has been reset to defaults.',
        };
      }

      const validated = validatePersistedData(parsed, osReducedMotion);
      let data = validated.data;
      let recoveredCheckpoint = false;

      // Crash-recovery policy: if a previous session terminated while an active
      // run was in flight, fold its last checkpoint into cumulative records once
      // and clear the checkpoint so it is never double-counted.
      if (data.pendingCheckpoint) {
        const mergedRecords = applyRunToRecords(data.records, data.pendingCheckpoint);
        data = {
          ...data,
          records: mergedRecords,
          pendingCheckpoint: null,
        };
        recoveredCheckpoint = true;
        await this.save(data);
      }

      return {
        data,
        recoveredFromCorruption: validated.repaired,
        recoveredCheckpoint,
        error: null,
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to read local storage.';
      return {
        data: createDefaultPersistedData(osReducedMotion),
        recoveredFromCorruption: false,
        recoveredCheckpoint: false,
        error: message,
      };
    }
  }

  save(data: PersistedData): Promise<boolean> {
    let ok = true;
    const payload = JSON.stringify({
      ...data,
      schemaVersion: STORAGE_SCHEMA_VERSION,
    });

    this.writeChain = this.writeChain
      .then(async () => {
        await this.store.setItem(STORAGE_KEY, payload);
        this.lastWriteError = null;
      })
      .catch((err) => {
        ok = false;
        this.lastWriteError =
          err instanceof Error ? err.message : 'Unable to save local data.';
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

  resetRecordsOnly(data: PersistedData): PersistedData {
    return {
      ...data,
      records: createEmptyRecords(),
      pendingCheckpoint: null,
    };
  }
}
