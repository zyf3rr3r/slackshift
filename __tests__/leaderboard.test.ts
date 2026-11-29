import {
  FirebaseLeaderboardService,
  isLeaderboardConfigured,
  validateHandle,
  type FetchLike,
  type FirebaseSession,
} from '../src/services/leaderboard';

describe('Leaderboard handle validation & configuration', () => {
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
});

describe('FirebaseLeaderboardService REST client', () => {
  const cfg = { projectId: 'slackshift', apiKey: 'AIzaTestKey' };

  test('authenticates anonymously, submits score via PATCH, and parses runQuery standings', async () => {
    const calls: { url: string; method: string; body?: string; auth?: string }[] = [];

    const mockFetch: FetchLike = async (url, init) => {
      const method = init?.method ?? 'GET';
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({
        url,
        method,
        body: typeof init?.body === 'string' ? init.body : undefined,
        auth: headers.Authorization,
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

      if (url.includes('documents/leaderboards_normal/anon-uid-1')) {
        return new Response(JSON.stringify({ name: 'ok' }), { status: 200 });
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
                  updatedAt: { stringValue: '2026-11-30T00:00:00.000Z' },
                },
              },
            },
            {
              // Malformed cheating score > clears * 30 should be skipped safely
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
                  updatedAt: { stringValue: '2026-11-30T00:00:00.000Z' },
                },
              },
            },
          ]),
          { status: 200 },
        );
      }

      return new Response('{}', { status: 404 });
    };

    const svc = new FirebaseLeaderboardService(cfg, mockFetch);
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
    expect(calls.some((c) => c.method === 'PATCH' && c.auth === 'Bearer id-token-1')).toBe(true);

    const fetchRes = await svc.fetchStandings('normal');
    expect(fetchRes.ok).toBe(true);
    expect(fetchRes.entries).toHaveLength(1);
    expect(fetchRes.entries[0]?.handle).toBe('Zel');
    expect(fetchRes.entries[0]?.score).toBe(1799);
  });

  test('refreshes expired Firebase session token via securetoken endpoint', async () => {
    const expiredSession: FirebaseSession = {
      uid: 'anon-uid-2',
      idToken: 'old-token',
      refreshToken: 'refresh-2',
      expiresAtMs: 500,
    };

    const mockFetch: FetchLike = async (url) => {
      if (url.includes('securetoken.googleapis.com')) {
        return new Response(
          JSON.stringify({
            user_id: 'anon-uid-2',
            id_token: 'fresh-token',
            refresh_token: 'refresh-2b',
            expires_in: '3600',
          }),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 200 });
    };

    const svc = new FirebaseLeaderboardService(cfg, mockFetch);
    const nextSession = await svc.ensureSession(expiredSession, 100_000);
    expect(nextSession?.idToken).toBe('fresh-token');
    expect(nextSession?.refreshToken).toBe('refresh-2b');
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
        clears: 1, // max possible = 30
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
