import {
  FirebaseLeaderboardService,
  isLeaderboardConfigured,
  isValidScoreSubmission,
  maxPossibleScoreForClears,
  validateHandle,
  type FetchLike,
  type FirebaseSession,
} from '../src/services/leaderboard';

describe('Leaderboard handle validation, score bounds, & configuration', () => {
  test('validateHandle normalizes spaces and enforces 3-16 safe characters', () => {
    expect(validateHandle('  Zel  99 ')).toEqual({ ok: true, handle: 'Zel 99', error: null });
    expect(validateHandle('Craft_01.a-b')).toEqual({
      ok: true,
      handle: 'Craft_01.a-b',
      error: null,
    });
    expect(validateHandle('ab').ok).toBe(false);
    expect(validateHandle('12345678901234567').ok).toBe(false);
    expect(validateHandle('bad@name!').ok).toBe(false);
  });

  test('isLeaderboardConfigured requires both projectId and apiKey', () => {
    expect(isLeaderboardConfigured({ projectId: '', apiKey: 'AIza123' })).toBe(false);
    expect(isLeaderboardConfigured({ projectId: 'slackshift', apiKey: '' })).toBe(false);
    expect(isLeaderboardConfigured({ projectId: 'slackshift', apiKey: 'AIza123' })).toBe(true);
  });

  test('isValidScoreSubmission enforces engine physics and twist score ceilings', () => {
    expect(maxPossibleScoreForClears(1)).toBe(40);
    expect(maxPossibleScoreForClears(4)).toBe(160);
    expect(maxPossibleScoreForClears(10)).toBe(1550);

    expect(
      isValidScoreSubmission({
        mode: 'normal',
        score: 20,
        clears: 1,
        misses: 3,
        accuracy: 25,
        elapsedSeconds: 8,
      }),
    ).toBe(true);

    // Too fast for even 0.4s lock-in clears + 1.7s misses
    expect(
      isValidScoreSubmission({
        mode: 'normal',
        score: 20,
        clears: 1,
        misses: 0,
        accuracy: 100,
        elapsedSeconds: 0.2,
      }),
    ).toBe(false);

    // Excess misses exceeding base lives + revive + golden restores
    expect(
      isValidScoreSubmission({
        mode: 'normal',
        score: 100,
        clears: 2,
        misses: 6,
        accuracy: 25,
        elapsedSeconds: 20,
      }),
    ).toBe(false);
  });
});

describe('FirebaseLeaderboardService REST client', () => {
  const cfg = { projectId: 'slackshift', apiKey: 'AIzaTestKey' };

  test('authenticates anonymously, commits with REQUEST_TIME + header API key, and parses timestampValue', async () => {
    const calls: {
      url: string;
      method: string;
      body?: string;
      headers: Record<string, string>;
    }[] = [];

    const mockFetch: FetchLike = async (url, init) => {
      const method = init?.method ?? 'GET';
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({
        url,
        method,
        body: typeof init?.body === 'string' ? init.body : undefined,
        headers,
      });

      if (url.includes('identitytoolkit.googleapis.com')) {
        return new Response(
          JSON.stringify({
            localId: 'anon-uid-1',
            idToken: 'id-token-1',
            refreshToken: 'refresh-1',
            expiresIn: '3600',
          }),
          { status: 200 },
        );
      }

      if (url.includes(':commit')) {
        return new Response(JSON.stringify({ writeResults: [{}] }), { status: 200 });
      }

      if (url.includes(':runQuery')) {
        return new Response(
          JSON.stringify([
            {
              document: {
                name: 'projects/slackshift/databases/(default)/documents/leaderboards_normal/anon-uid-1',
                fields: {
                  handle: { stringValue: 'Zel' },
                  mode: { stringValue: 'normal' },
                  score: { integerValue: '1799' },
                  clears: { integerValue: '72' },
                  misses: { integerValue: '3' },
                  accuracy: { integerValue: '96' },
                  elapsedSeconds: { doubleValue: 210 },
                  updatedAt: { timestampValue: '2026-11-30T00:00:00.000Z' },
                },
              },
            },
            {
              // Malformed cheating score should be skipped safely
              document: {
                name: 'projects/slackshift/databases/(default)/documents/leaderboards_normal/cheater',
                fields: {
                  handle: { stringValue: 'Fake' },
                  mode: { stringValue: 'normal' },
                  score: { integerValue: '99999' },
                  clears: { integerValue: '2' },
                  misses: { integerValue: '0' },
                  accuracy: { integerValue: '100' },
                  elapsedSeconds: { doubleValue: 10 },
                  updatedAt: { timestampValue: '2026-11-30T00:00:00.000Z' },
                },
              },
            },
          ]),
          { status: 200 },
        );
      }

      return new Response('{}', { status: 404 });
    };

    const svc = new FirebaseLeaderboardService(cfg, mockFetch, async () => 'app-check-tok');
    const submitRes = await svc.submitScore(
      {
        mode: 'normal',
        handle: 'Zel',
        score: 1799,
        clears: 72,
        misses: 3,
        accuracy: 96,
        elapsedSeconds: 210,
        updatedAt: '2026-11-30T00:00:00.000Z',
      },
      null,
      1_000_000,
    );

    expect(submitRes.ok).toBe(true);
    expect(submitRes.session?.uid).toBe('anon-uid-1');

    // Verify no ?key= query string leaks and headers are set properly
    expect(calls.every((c) => !c.url.includes('?key='))).toBe(true);
    expect(calls.every((c) => c.headers['X-Goog-Api-Key'] === 'AIzaTestKey')).toBe(true);
    expect(calls.every((c) => c.headers['X-Firebase-AppCheck'] === 'app-check-tok')).toBe(true);

    const commitCall = calls.find((c) => c.url.includes(':commit'));
    expect(commitCall?.method).toBe('POST');
    expect(commitCall?.headers.Authorization).toBe('Bearer id-token-1');
    expect(commitCall?.body).toContain('"setToServerValue":"REQUEST_TIME"');
    expect(commitCall?.body).toContain('leaderboards_normal/anon-uid-1');

    const fetchRes = await svc.fetchStandings('normal');
    expect(fetchRes.ok).toBe(true);
    expect(fetchRes.entries).toHaveLength(1);
    expect(fetchRes.entries[0]?.handle).toBe('Zel');
    expect(fetchRes.entries[0]?.score).toBe(1799);
    expect(fetchRes.entries[0]?.updatedAt).toBe('2026-11-30T00:00:00.000Z');
  });

  test('on 401 refreshes token preserving uid first, and rebuilds doc path if falling back to new signup', async () => {
    const validSession: FirebaseSession = {
      uid: 'old-uid',
      idToken: 'revoked-token',
      refreshToken: 'refresh-ok',
      expiresAtMs: Date.now() + 600_000,
    };

    // Case A: refresh succeeds -> reuses old-uid
    let patchUids: string[] = [];
    const svcRefresh = new FirebaseLeaderboardService(cfg, async (url, init) => {
      if (url.includes('securetoken.googleapis.com')) {
        return new Response(
          JSON.stringify({
            user_id: 'old-uid',
            id_token: 'refreshed-token',
            refresh_token: 'refresh-2',
            expires_in: '3600',
          }),
          { status: 200 },
        );
      }
      if (url.includes(':commit')) {
        const parsed = JSON.parse(String(init?.body)) as {
          writes: { update: { name: string } }[];
        };
        patchUids.push(parsed.writes[0]?.update.name.split('/').pop() ?? '');
        const auth = (init?.headers as Record<string, string>).Authorization;
        if (auth === 'Bearer revoked-token') {
          return new Response('{}', { status: 401 });
        }
        return new Response('{}', { status: 200 });
      }
      return new Response('{}', { status: 404 });
    });

    const resA = await svcRefresh.submitScore(
      {
        mode: 'normal',
        handle: 'Zel',
        score: 200,
        clears: 10,
        misses: 2,
        accuracy: 83,
        elapsedSeconds: 30,
        updatedAt: '2026-11-30T00:00:00.000Z',
      },
      validSession,
    );
    expect(resA.ok).toBe(true);
    expect(resA.session?.uid).toBe('old-uid');
    expect(patchUids).toEqual(['old-uid', 'old-uid']);

    // Case B: refresh fails -> signs up new-uid and rebuilds commit path with new-uid
    patchUids = [];
    const svcFallback = new FirebaseLeaderboardService(cfg, async (url, init) => {
      if (url.includes('securetoken.googleapis.com')) {
        return new Response('{}', { status: 400 });
      }
      if (url.includes('identitytoolkit.googleapis.com')) {
        return new Response(
          JSON.stringify({
            localId: 'new-uid',
            idToken: 'new-token',
            refreshToken: 'new-refresh',
            expiresIn: '3600',
          }),
          { status: 200 },
        );
      }
      if (url.includes(':commit')) {
        const parsed = JSON.parse(String(init?.body)) as {
          writes: { update: { name: string } }[];
        };
        patchUids.push(parsed.writes[0]?.update.name.split('/').pop() ?? '');
        const auth = (init?.headers as Record<string, string>).Authorization;
        if (auth === 'Bearer revoked-token') {
          return new Response('{}', { status: 401 });
        }
        return new Response('{}', { status: 200 });
      }
      return new Response('{}', { status: 404 });
    });

    const resB = await svcFallback.submitScore(
      {
        mode: 'normal',
        handle: 'Zel',
        score: 200,
        clears: 10,
        misses: 2,
        accuracy: 83,
        elapsedSeconds: 30,
        updatedAt: '2026-11-30T00:00:00.000Z',
      },
      validSession,
    );
    expect(resB.ok).toBe(true);
    expect(resB.session?.uid).toBe('new-uid');
    expect(patchUids).toEqual(['old-uid', 'new-uid']);
  });

  test('rejects impossible score client-side and handles offline fetch failure gracefully', async () => {
    const offlineFetch: FetchLike = async () => {
      throw new Error('Network request failed');
    };
    const svc = new FirebaseLeaderboardService(cfg, offlineFetch);

    const bad = await svc.submitScore(
      {
        mode: 'normal',
        handle: 'Zel',
        score: 500,
        clears: 1,
        misses: 0,
        accuracy: 100,
        elapsedSeconds: 5,
        updatedAt: '2026-11-30T00:00:00.000Z',
      },
      null,
    );
    expect(bad.ok).toBe(false);
    expect(bad.skippedReason).toBe('invalid_score');

    const offlineStandings = await svc.fetchStandings('normal');
    expect(offlineStandings.ok).toBe(false);
    expect(offlineStandings.configured).toBe(true);
    expect(offlineStandings.error).toContain('Offline');
  });
});
