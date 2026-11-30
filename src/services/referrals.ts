import { REFERRAL_MIN_CLEARS_PROOF } from '../engine';
import type { FirebaseLeaderboardService, FirebaseSession } from './leaderboard';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const INVITE_CODE_REGEX = /^[A-Z2-9]{6}$/;

export interface EnsureInviteCodeResult {
  readonly ok: boolean;
  readonly code: string;
  readonly session: FirebaseSession | null;
  readonly error: string | null;
}

export interface FetchReferralsResult {
  readonly ok: boolean;
  readonly count: number;
  readonly session: FirebaseSession | null;
  readonly error: string | null;
}

export interface RedeemInviteResult {
  readonly ok: boolean;
  readonly code: string;
  readonly session: FirebaseSession | null;
  readonly error: string | null;
}

export function normalizeInviteCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

export function isValidInviteCode(raw: string): boolean {
  return INVITE_CODE_REGEX.test(normalizeInviteCode(raw));
}

export function deriveInviteCode(uid: string, salt: number = 0): string {
  let hash = (0x811c9dc5 ^ salt) >>> 0;
  for (let i = 0; i < uid.length; i++) {
    hash ^= uid.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  let out = '';
  for (let k = 0; k < 6; k++) {
    hash ^= hash >>> 13;
    hash = Math.imul(hash, 0x5bd1e995) >>> 0;
    out += CODE_ALPHABET[hash % CODE_ALPHABET.length]!;
  }
  return out;
}

export function buildInviteShareMessage(code: string): string {
  const clean = normalizeInviteCode(code);
  const url = clean
    ? `https://zyf3rr3r.github.io/slackshift/?ref=${encodeURIComponent(clean)}`
    : 'https://zyf3rr3r.github.io/slackshift/';
  return (
    `Try SLACKSHIFT on Android (${url}). ` +
    `Clear 2 gates and enter my invite code ${clean} in Invite -> Claim +1 Revive so we both earn a Revive!`
  );
}

export class FirebaseReferralService {
  private readonly leaderboard: FirebaseLeaderboardService;

  constructor(leaderboard: FirebaseLeaderboardService) {
    this.leaderboard = leaderboard;
  }

  private docBaseUrl(): string {
    const projectId = encodeURIComponent(this.leaderboard.getConfig().projectId);
    return `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents`;
  }

  async ensureInviteCode(
    existingCode: string,
    currentSession: FirebaseSession | null,
    nowMs: number = Date.now(),
  ): Promise<EnsureInviteCodeResult> {
    if (!this.leaderboard.isConfigured()) {
      return {
        ok: false,
        code: '',
        session: currentSession,
        error: 'Global invites are unavailable offline or in unconfigured builds.',
      };
    }

    let session = currentSession;
    try {
      session = await this.leaderboard.ensureSession(currentSession, nowMs);
      if (!session) {
        return {
          ok: false,
          code: '',
          session: currentSession,
          error: 'Unable to start verified player session.',
        };
      }

      const cleanExisting = normalizeInviteCode(existingCode);
      const candidates = INVITE_CODE_REGEX.test(cleanExisting)
        ? [cleanExisting]
        : [0, 1, 2, 3, 4].map((salt) => deriveInviteCode(session!.uid, salt));

      for (const candidate of candidates) {
        const res = await this.tryClaimInviteCode(candidate, session, nowMs);
        if (res.session) {
          session = res.session;
        }
        if (res.ok) {
          return {
            ok: true,
            code: candidate,
            session,
            error: null,
          };
        }
      }

      return {
        ok: false,
        code: '',
        session,
        error: 'Could not reserve an invite code right now. Try again shortly.',
      };
    } catch {
      return {
        ok: false,
        code: '',
        session,
        error: 'Offline or unable to register invite code.',
      };
    }
  }

  private async tryClaimInviteCode(
    code: string,
    sessionIn: FirebaseSession,
    nowMs: number,
  ): Promise<{ ok: boolean; session: FirebaseSession }> {
    let session = sessionIn;
    const base = this.docBaseUrl();
    const docName = `projects/${this.leaderboard.getConfig().projectId}/databases/(default)/documents/invite_codes/${code}`;
    const commitUrl = `${base}:commit`;

    const sendCreate = async (activeSession: FirebaseSession): Promise<Response> => {
      return this.leaderboard.performRequest(commitUrl, {
        method: 'POST',
        headers: await this.leaderboard.buildHeaders({
          'Content-Type': 'application/json',
          Authorization: `Bearer ${activeSession.idToken}`,
        }),
        body: JSON.stringify({
          writes: [
            {
              currentDocument: { exists: false },
              update: {
                name: docName,
                fields: {
                  inviterUid: { stringValue: activeSession.uid },
                },
              },
              updateTransforms: [
                {
                  fieldPath: 'createdAt',
                  setToServerValue: 'REQUEST_TIME',
                },
              ],
            },
          ],
        }),
      });
    };

    let res = await sendCreate(session);
    if (res.status === 401) {
      const recovered = await this.leaderboard.recoverSession(session, nowMs);
      if (recovered) {
        session = recovered;
        res = await sendCreate(session);
      }
    }

    if (res.ok) {
      return { ok: true, session };
    }

    // If document already exists, check if it already belongs to this device's UID
    if (res.status === 400 || res.status === 409) {
      const getRes = await this.leaderboard.performRequest(`${base}/invite_codes/${code}`, {
        method: 'GET',
        headers: await this.leaderboard.buildHeaders({
          Authorization: `Bearer ${session.idToken}`,
        }),
      });
      if (getRes.ok) {
        const doc = (await getRes.json()) as {
          fields?: { inviterUid?: { stringValue?: string } };
        };
        if (doc.fields?.inviterUid?.stringValue === session.uid) {
          return { ok: true, session };
        }
      }
    }

    return { ok: false, session };
  }

  async fetchVerifiedReferralCount(
    currentSession: FirebaseSession | null,
    nowMs: number = Date.now(),
  ): Promise<FetchReferralsResult> {
    if (!this.leaderboard.isConfigured()) {
      return {
        ok: false,
        count: 0,
        session: currentSession,
        error: 'Global invites are unavailable in this build.',
      };
    }

    let session = currentSession;
    try {
      session = await this.leaderboard.ensureSession(currentSession, nowMs);
      if (!session) {
        return {
          ok: false,
          count: 0,
          session: currentSession,
          error: 'Could not verify player session.',
        };
      }

      const queryUrl = `${this.docBaseUrl()}:runQuery`;
      const runQuery = async (activeSession: FirebaseSession): Promise<Response> => {
        return this.leaderboard.performRequest(queryUrl, {
          method: 'POST',
          headers: await this.leaderboard.buildHeaders({
            'Content-Type': 'application/json',
            Authorization: `Bearer ${activeSession.idToken}`,
          }),
          body: JSON.stringify({
            structuredQuery: {
              from: [{ collectionId: 'referral_claims' }],
              where: {
                fieldFilter: {
                  field: { fieldPath: 'inviterUid' },
                  op: 'EQUAL',
                  value: { stringValue: activeSession.uid },
                },
              },
              limit: 20,
            },
          }),
        });
      };

      let res = await runQuery(session);
      if (res.status === 401) {
        const recovered = await this.leaderboard.recoverSession(session, nowMs);
        if (recovered) {
          session = recovered;
          res = await runQuery(session);
        }
      }

      if (!res.ok) {
        return {
          ok: false,
          count: 0,
          session,
          error: `Could not check verified installs (${res.status}).`,
        };
      }

      const rows = (await res.json()) as { document?: unknown }[];
      const count = Array.isArray(rows) ? rows.filter((r) => Boolean(r?.document)).length : 0;

      return {
        ok: true,
        count,
        session,
        error: null,
      };
    } catch {
      return {
        ok: false,
        count: 0,
        session,
        error: 'Offline. Connect to check friend installs.',
      };
    }
  }

  async redeemInviteCode(
    rawCode: string,
    clearsProof: number,
    currentSession: FirebaseSession | null,
    nowMs: number = Date.now(),
  ): Promise<RedeemInviteResult> {
    const code = normalizeInviteCode(rawCode);
    if (!INVITE_CODE_REGEX.test(code)) {
      return {
        ok: false,
        code,
        session: currentSession,
        error: 'Enter a valid 6-character invite code.',
      };
    }

    const safeClears = Math.floor(clearsProof);
    if (!Number.isFinite(safeClears) || safeClears < REFERRAL_MIN_CLEARS_PROOF) {
      return {
        ok: false,
        code,
        session: currentSession,
        error: `Clear at least ${REFERRAL_MIN_CLEARS_PROOF} gates first to verify your install.`,
      };
    }

    if (!this.leaderboard.isConfigured()) {
      return {
        ok: false,
        code,
        session: currentSession,
        error: 'Global invites are not connected in this build.',
      };
    }

    let session = currentSession;
    try {
      session = await this.leaderboard.ensureSession(currentSession, nowMs);
      if (!session) {
        return {
          ok: false,
          code,
          session: currentSession,
          error: 'Could not start verified player session.',
        };
      }

      const base = this.docBaseUrl();
      const getInvite = async (activeSession: FirebaseSession): Promise<Response> =>
        this.leaderboard.performRequest(`${base}/invite_codes/${code}`, {
          method: 'GET',
          headers: await this.leaderboard.buildHeaders({
            Authorization: `Bearer ${activeSession.idToken}`,
          }),
        });

      let inviteRes = await getInvite(session);
      if (inviteRes.status === 401) {
        const recovered = await this.leaderboard.recoverSession(session, nowMs);
        if (recovered) {
          session = recovered;
          inviteRes = await getInvite(session);
        }
      }

      if (inviteRes.status === 404) {
        return {
          ok: false,
          code,
          session,
          error: 'Invite code not found. Check the 6 characters.',
        };
      }

      if (!inviteRes.ok) {
        return {
          ok: false,
          code,
          session,
          error: `Could not verify invite code (${inviteRes.status}).`,
        };
      }

      const inviteDoc = (await inviteRes.json()) as {
        fields?: { inviterUid?: { stringValue?: string } };
      };
      const inviterUid = inviteDoc.fields?.inviterUid?.stringValue ?? '';
      if (!inviterUid) {
        return {
          ok: false,
          code,
          session,
          error: 'Invite code record is invalid.',
        };
      }

      if (inviterUid === session.uid) {
        return {
          ok: false,
          code,
          session,
          error: 'You cannot claim your own invite code on the same device.',
        };
      }

      const docName = `projects/${this.leaderboard.getConfig().projectId}/databases/(default)/documents/referral_claims/${session.uid}`;
      const commitUrl = `${base}:commit`;
      const sendClaim = async (activeSession: FirebaseSession): Promise<Response> =>
        this.leaderboard.performRequest(commitUrl, {
          method: 'POST',
          headers: await this.leaderboard.buildHeaders({
            'Content-Type': 'application/json',
            Authorization: `Bearer ${activeSession.idToken}`,
          }),
          body: JSON.stringify({
            writes: [
              {
                currentDocument: { exists: false },
                update: {
                  name: docName,
                  fields: {
                    inviterUid: { stringValue: inviterUid },
                    inviteeUid: { stringValue: activeSession.uid },
                    code: { stringValue: code },
                    clearsProof: { integerValue: String(safeClears) },
                  },
                },
                updateTransforms: [
                  {
                    fieldPath: 'createdAt',
                    setToServerValue: 'REQUEST_TIME',
                  },
                ],
              },
            ],
          }),
        });

      let claimRes = await sendClaim(session);
      if (claimRes.status === 401) {
        const recovered = await this.leaderboard.recoverSession(session, nowMs);
        if (recovered) {
          session = recovered;
          claimRes = await sendClaim(session);
        }
      }

      if (claimRes.status === 409) {
        return {
          ok: false,
          code,
          session,
          error: 'This device already redeemed an invite code.',
        };
      }

      if (!claimRes.ok) {
        return {
          ok: false,
          code,
          session,
          error:
            claimRes.status === 403
              ? 'Invite already claimed or invalid code.'
              : `Could not claim invite (${claimRes.status}).`,
        };
      }

      return {
        ok: true,
        code,
        session,
        error: null,
      };
    } catch {
      return {
        ok: false,
        code,
        session,
        error: 'Offline. Connect to claim invite.',
      };
    }
  }
}
