import {
  SECURE_SESSION_KEY,
  STORAGE_KEY,
  SlackshiftStorage,
  createDefaultPersistedData,
  formatPlaytestLog,
  getAvailableRevives,
  type KeyValueStore,
  type SecureStoreAdapter,
} from '../src/services/storage';

class MemoryStore implements KeyValueStore {
  map = new Map<string, string>();
  failWrites = false;

  async getItem(key: string): Promise<string | null> {
    return this.map.get(key) ?? null;
  }

  async setItem(key: string, value: string): Promise<void> {
    if (this.failWrites) {
      throw new Error('Disk full');
    }
    this.map.set(key, value);
  }
}

class MemorySecureStore implements SecureStoreAdapter {
  map = new Map<string, string>();

  async getItem(key: string): Promise<string | null> {
    return this.map.get(key) ?? null;
  }

  async setItem(key: string, value: string): Promise<void> {
    this.map.set(key, value);
  }

  async deleteItem(key: string): Promise<void> {
    this.map.delete(key);
  }
}

describe('SlackshiftStorage resilience, secure session isolation, and accounting', () => {
  test('recovers safely from corrupted JSON and invalid field values', async () => {
    const store = new MemoryStore();
    const secure = new MemorySecureStore();
    store.map.set(STORAGE_KEY, '{not-valid-json');
    const repo = new SlackshiftStorage(store, secure);

    const res = await repo.load(true);
    expect(res.recoveredFromCorruption).toBe(true);
    expect(res.error).not.toBeNull();
    expect(res.data.settings.theme).toBe('workshop');
    expect(res.data.settings.sound).toBe(true);
    expect(res.data.settings.music).toBe(true);
    expect(res.data.settings.reducedMotion).toBe(true);
    expect(res.data.records.runs).toBe(0);

    // Partial / hostile payload with negative stats and bad theme
    store.map.set(
      STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 1,
        settings: { theme: 'neon-garbage', mode: 'turbo', sound: false },
        records: { runs: -5, activeSeconds: Number.NaN, best: { normal: 420, expert: -10 } },
      }),
    );
    const res2 = await repo.load(false);
    expect(res2.recoveredFromCorruption).toBe(true);
    expect(res2.data.settings.theme).toBe('workshop');
    expect(res2.data.settings.mode).toBe('normal');
    expect(res2.data.settings.sound).toBe(false);
    expect(res2.data.records.runs).toBe(0);
    expect(res2.data.records.activeSeconds).toBe(0);
    expect(res2.data.records.best.normal).toBe(420);
    expect(res2.data.records.best.expert).toBe(0);
  });

  test('isolates firebaseSession in SecureStore and migrates/scrubs legacy plaintext sessions', async () => {
    const store = new MemoryStore();
    const secure = new MemorySecureStore();
    const repo = new SlackshiftStorage(store, secure);

    const session = {
      uid: 'anon-1',
      idToken: 'secret-id-token',
      refreshToken: 'secret-refresh-token',
      expiresAtMs: 9_999_999,
    };

    const data = {
      ...createDefaultPersistedData(false),
      firebaseSession: session,
    };
    expect(await repo.save(data)).toBe(true);

    const rawPublic = store.map.get(STORAGE_KEY) ?? '';
    expect(rawPublic).not.toContain('secret-id-token');
    expect(rawPublic).not.toContain('secret-refresh-token');
    expect(secure.map.get(SECURE_SESSION_KEY)).toContain('secret-refresh-token');

    // Legacy plaintext AsyncStorage payload gets migrated into SecureStore & scrubbed on load
    const legacyStore = new MemoryStore();
    const legacySecure = new MemorySecureStore();
    legacyStore.map.set(
      STORAGE_KEY,
      JSON.stringify({
        ...createDefaultPersistedData(false),
        firebaseSession: session,
      }),
    );
    const legacyRepo = new SlackshiftStorage(legacyStore, legacySecure);
    const loaded = await legacyRepo.load(false);
    expect(loaded.data.firebaseSession).toEqual(session);
    expect(legacySecure.map.get(SECURE_SESSION_KEY)).toContain('secret-refresh-token');
    expect(legacyStore.map.get(STORAGE_KEY)).not.toContain('secret-refresh-token');
  });

  test('commits each run exactly once, isolates mode bests, and preserves preferences on reset', async () => {
    const store = new MemoryStore();
    const secure = new MemorySecureStore();
    const repo = new SlackshiftStorage(store, secure);

    let data = createDefaultPersistedData(false);
    data = {
      ...data,
      settings: { ...data.settings, theme: 'titanium', highContrast: true },
    };
    data = repo.recordRunStarted(data, false);
    const commit1 = repo.commitRunOnce(data, {
      runId: 1,
      mode: 'normal',
      score: 1799,
      clears: 72,
      misses: 3,
      elapsed: 210,
    });
    expect(commit1.committed).toBe(true);
    data = commit1.data;

    // Duplicate commit of same runId must be ignored
    const dup = repo.commitRunOnce(data, {
      runId: 1,
      mode: 'normal',
      score: 1799,
      clears: 72,
      misses: 3,
      elapsed: 210,
    });
    expect(dup.committed).toBe(false);
    expect(dup.data.records.clears).toBe(72);
    expect(dup.data.records.activeSeconds).toBe(210);

    // Retry in expert mode does not overwrite normal best
    data = repo.recordRunStarted(data, true);
    data = repo.commitRunOnce(data, {
      runId: 2,
      mode: 'expert',
      score: 520,
      clears: 20,
      misses: 3,
      elapsed: 65,
    }).data;

    expect(data.records.runs).toBe(2);
    expect(data.records.retries).toBe(1);
    expect(data.records.best.normal).toBe(1799);
    expect(data.records.best.expert).toBe(520);
    expect(data.records.best.practice).toBe(0);
    expect(data.records.longestRunSeconds).toBe(210);

    expect(formatPlaytestLog(data.records)).toContain('best 1799');

    // Reset clears records only and keeps preferences & tutorial completion intact
    const reset = repo.resetRecordsOnly({
      ...data,
      profile: { ...data.profile, tutorialCompleted: true },
    });
    expect(reset.records.runs).toBe(0);
    expect(reset.records.best.normal).toBe(0);
    expect(reset.settings.theme).toBe('titanium');
    expect(reset.settings.highContrast).toBe(true);
    expect(reset.profile.tutorialCompleted).toBe(true);
  });

  test('crash checkpoint is folded once on reload and cleared', async () => {
    const store = new MemoryStore();
    const secure = new MemorySecureStore();
    const repo = new SlackshiftStorage(store, secure);
    let data = repo.recordRunStarted(createDefaultPersistedData(false), false);
    data = repo.withCheckpoint(data, {
      runId: 5,
      mode: 'normal',
      score: 310,
      clears: 14,
      misses: 1,
      elapsed: 48,
    });
    await repo.save(data);

    // Simulate fresh cold start
    const reloaded = new SlackshiftStorage(store, secure);
    const firstLoad = await reloaded.load(false);
    expect(firstLoad.recoveredCheckpoint).toBe(true);
    expect(firstLoad.data.records.best.normal).toBe(310);
    expect(firstLoad.data.records.clears).toBe(14);
    expect(firstLoad.data.pendingCheckpoint).toBeNull();

    // Second cold start must NOT double-count the checkpoint
    const secondLoad = await new SlackshiftStorage(store, secure).load(false);
    expect(secondLoad.recoveredCheckpoint).toBe(false);
    expect(secondLoad.data.records.clears).toBe(14);
  });

  test('surfaces sanitized write failure without leaking internal error details', async () => {
    const store = new MemoryStore();
    const secure = new MemorySecureStore();
    store.failWrites = true;
    const repo = new SlackshiftStorage(store, secure);
    const ok = await repo.save(createDefaultPersistedData(false));
    expect(ok).toBe(false);
    expect(repo.getLastWriteError()).toBe('Unable to save local data on this device.');
  });

  test('migrates v1 records losslessly to v2 and preserves handle on record reset', async () => {
    const store = new MemoryStore();
    const secure = new MemorySecureStore();
    store.map.set(
      STORAGE_KEY,
      JSON.stringify({
        schemaVersion: 1,
        settings: {
          theme: 'crystal',
          sound: false,
          haptics: true,
          reducedMotion: false,
          highContrast: true,
          strips: false,
          mode: 'expert',
        },
        records: {
          runs: 4,
          retries: 1,
          activeSeconds: 180,
          clears: 40,
          misses: 6,
          longestRunSeconds: 95,
          best: { normal: 610, expert: 890, practice: 120 },
        },
        pendingCheckpoint: null,
      }),
    );

    const repo = new SlackshiftStorage(store, secure);
    const loaded = await repo.load(false);
    expect(loaded.recoveredFromCorruption).toBe(false);
    expect(loaded.data.schemaVersion).toBe(2);
    expect(loaded.data.settings.theme).toBe('crystal');
    expect(loaded.data.records.best.expert).toBe(890);
    expect(loaded.data.profile).toEqual({
      handle: '',
      leaderboardOptIn: true,
      tutorialCompleted: true,
      globalPromptAnswered: false,
      inviteCode: '',
      redeemedInviteCode: '',
      verifiedReferralsCount: 0,
      revivesConsumed: 0,
    });

    let data = {
      ...loaded.data,
      profile: {
        ...loaded.data.profile,
        handle: 'Zel',
        leaderboardOptIn: true,
        tutorialCompleted: true,
        globalPromptAnswered: true,
        verifiedReferralsCount: 2,
        redeemedInviteCode: 'SLK7K4',
        revivesConsumed: 1,
      },
    };
    expect(getAvailableRevives(data.profile)).toBe(2);

    data = repo.recordRevivedRunDelta(data, {
      mode: 'normal',
      score: 940,
      extraClears: 5,
      extraMisses: 1,
      extraElapsed: 18,
    });
    expect(data.records.best.normal).toBe(940);
    expect(data.records.clears).toBe(45);
    expect(data.records.runs).toBe(4);
    data = repo.queuePendingSubmission(data, {
      mode: 'expert',
      handle: 'Zel',
      score: 450,
      clears: 20,
      misses: 3,
      accuracy: 87,
      elapsedSeconds: 50,
      updatedAt: '2026-11-30T00:00:00.000Z',
    });
    data = repo.queuePendingSubmission(data, {
      mode: 'expert',
      handle: 'Zel',
      score: 300,
      clears: 15,
      misses: 3,
      accuracy: 83,
      elapsedSeconds: 40,
      updatedAt: '2026-11-30T00:01:00.000Z',
    });
    expect(data.pendingSubmissions.expert?.score).toBe(450);

    const reset = repo.resetRecordsOnly(data);
    expect(reset.records.best.expert).toBe(0);
    expect(reset.pendingSubmissions.expert).toBeNull();
    expect(reset.profile.handle).toBe('Zel');
    expect(reset.profile.verifiedReferralsCount).toBe(2);
    expect(reset.settings.theme).toBe('crystal');
  });
});
