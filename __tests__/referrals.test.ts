import {
  FirebaseLeaderboardService,
  type FetchLike,
  type FirebaseSession,
} from '../src/services/leaderboard';
import {
  FirebaseReferralService,
  buildInviteShareMessage,
  deriveInviteCode,
  isValidInviteCode,
  normalizeInviteCode,
} from '../src/services/referrals';

describe('FirebaseReferralService anti-abuse verified install flow', () => {
  const cfg = { projectId: 'slackshift', apiKey: 'AIzaTestKey' };
  const validSession: FirebaseSession = {
    uid: 'user-a-123',
    idToken: 'tok-a',
    refreshToken: 'ref-a',
    expiresAtMs: Date.now() + 600_000,
  };

  test('normalizes and validates unambiguous 6-char invite codes', () => {
    const code = deriveInviteCode('user-a-123');
    expect(isValidInviteCode(code)).toBe(true);
    expect(code).toMatch(/^[A-Z2-9]{6}$/);
    expect(deriveInviteCode('user-a-123')).toBe(code);
    expect(normalizeInviteCode(` ${code.toLowerCase().slice(0, 3)}-${code.slice(3)} `)).toBe(code);
    expect(buildInviteShareMessage(code)).toContain(`?ref=${code}`);
    expect(isValidInviteCode('ABC')).toBe(false);
    expect(isValidInviteCode('AB01OI')).toBe(false);
  });

  test('ensureInviteCode registers invite_codes/{code} via commit with REQUEST_TIME & API key header', async () => {
    const calls: { url: string; body?: string; headers: Record<string, string> }[] = [];
    const mockFetch: FetchLike = async (url, init) => {
      calls.push({
        url,
        body: typeof init?.body === 'string' ? init.body : undefined,
        headers: (init?.headers ?? {}) as Record<string, string>,
      });
      if (url.includes(':commit')) {
        return new Response(JSON.stringify({ writeResults: [{}] }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    };

    const lb = new FirebaseLeaderboardService(cfg, mockFetch);
    const refSvc = new FirebaseReferralService(lb);
    const res = await refSvc.ensureInviteCode('', validSession);

    expect(res.ok).toBe(true);
    expect(res.code).toBe(deriveInviteCode('user-a-123'));
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).not.toContain('?key=');
    expect(calls[0]!.headers['X-Goog-Api-Key']).toBe('AIzaTestKey');
    expect(calls[0]!.body).toContain('"setToServerValue":"REQUEST_TIME"');
    expect(calls[0]!.body).toContain(`invite_codes/${res.code}`);
  });

  test('redeemInviteCode enforces clearsProof >= 2, blocks self-referral, and records referral_claims', async () => {
    const inviterCode = deriveInviteCode('inviter-uid-999');
    const calls: { url: string; method: string; body?: string }[] = [];

    const mockFetch: FetchLike = async (url, init) => {
      const method = init?.method ?? 'GET';
      calls.push({ url, method, body: typeof init?.body === 'string' ? init.body : undefined });
      if (url.endsWith(`/invite_codes/${inviterCode}`)) {
        return new Response(
          JSON.stringify({ fields: { inviterUid: { stringValue: 'inviter-uid-999' } } }),
          { status: 200 },
        );
      }
      if (url.includes(`/invite_codes/SELF22`)) {
        return new Response(
          JSON.stringify({ fields: { inviterUid: { stringValue: 'user-a-123' } } }),
          { status: 200 },
        );
      }
      if (url.endsWith('/invite_codes/NOPE99')) {
        return new Response('{}', { status: 404 });
      }
      if (url.includes(':commit')) {
        return new Response(JSON.stringify({ writeResults: [{}] }), { status: 200 });
      }
      return new Response('{}', { status: 404 });
    };

    const lb = new FirebaseLeaderboardService(cfg, mockFetch);
    const refSvc = new FirebaseReferralService(lb);

    // Gate proof < 2 rejected client-side before any network call
    const tooEarly = await refSvc.redeemInviteCode(inviterCode, 1, validSession);
    expect(tooEarly.ok).toBe(false);
    expect(tooEarly.error).toContain('Clear at least 2 gates');
    expect(calls).toHaveLength(0);

    // Self-referral blocked
    const selfRes = await refSvc.redeemInviteCode('SELF22', 4, validSession);
    expect(selfRes.ok).toBe(false);
    expect(selfRes.error).toContain('own invite code');

    // Missing code returns clear message
    const missingRes = await refSvc.redeemInviteCode('NOPE99', 4, validSession);
    expect(missingRes.ok).toBe(false);
    expect(missingRes.error).toContain('not found');

    // Valid friend install claim succeeds
    const okRes = await refSvc.redeemInviteCode(inviterCode, 3, validSession);
    expect(okRes.ok).toBe(true);
    expect(okRes.code).toBe(inviterCode);
    const claimCommit = calls.find((c) => c.url.includes(':commit'));
    expect(claimCommit?.body).toContain('referral_claims/user-a-123');
    expect(claimCommit?.body).toContain('"clearsProof":{"integerValue":"3"}');
  });

  test('fetchVerifiedReferralCount counts verified referral_claims documents for inviter', async () => {
    const mockFetch: FetchLike = async (url) => {
      if (url.includes(':runQuery')) {
        return new Response(
          JSON.stringify([{ document: { name: 'claim1' } }, { document: { name: 'claim2' } }]),
          { status: 200 },
        );
      }
      return new Response('{}', { status: 404 });
    };

    const lb = new FirebaseLeaderboardService(cfg, mockFetch);
    const refSvc = new FirebaseReferralService(lb);
    const res = await refSvc.fetchVerifiedReferralCount(validSession);
    expect(res.ok).toBe(true);
    expect(res.count).toBe(2);
  });
});
