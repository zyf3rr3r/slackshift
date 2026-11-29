import type { Mode } from '../engine';

export interface FirebaseConfig {
  readonly projectId: string;
  readonly apiKey: string;
}

export interface FirebaseSession {
  readonly uid: string;
  readonly idToken: string;
  readonly refreshToken: string;
  readonly expiresAtMs: number;
}

export interface LeaderboardEntry {
  readonly uid: string;
  readonly handle: string;
  readonly mode: Mode;
  readonly score: number;
  readonly clears: number;
  readonly misses: number;
  readonly accuracy: number;
  readonly elapsedSeconds: number;
  readonly updatedAt: string;
}

export interface PendingLeaderboardSubmission {
  readonly mode: Mode;
  readonly handle: string;
  readonly score: number;
  readonly clears: number;
  readonly misses: number;
  readonly accuracy: number;
  readonly elapsedSeconds: number;
  readonly updatedAt: string;
}

export interface HandleValidationResult {
  readonly ok: boolean;
  readonly handle: string;
  readonly error: string | null;
}

export interface LeaderboardFetchResult {
  readonly ok: boolean;
  readonly configured: boolean;
  readonly entries: readonly LeaderboardEntry[];
  readonly error: string | null;
}

export interface LeaderboardSubmitResult {
  readonly ok: boolean;
  readonly configured: boolean;
  readonly skippedReason?: 'not_configured' | 'invalid_handle' | 'invalid_score';
  readonly session: FirebaseSession | null;
  readonly error: string | null;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

const HANDLE_REGEX = /^[A-Za-z0-9 _.-]{3,16}$/;
const REQUEST_TIMEOUT_MS = 8000;

export function getFirebaseConfig(): FirebaseConfig {
  return {
    projectId: (process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID ?? '').trim(),
    apiKey: (process.env.EXPO_PUBLIC_FIREBASE_API_KEY ?? '').trim(),
  };
}

export function isLeaderboardConfigured(config: FirebaseConfig = getFirebaseConfig()): boolean {
  return config.projectId.length > 0 && config.apiKey.length > 0;
}

export function validateHandle(raw: string): HandleValidationResult {
  const normalized = raw.trim().replace(/\s+/g, ' ');
  if (normalized.length < 3) {
    return {
      ok: false,
      handle: normalized,
      error: 'Use at least 3 characters for your handle.',
    };
  }
  if (normalized.length > 16) {
    return {
      ok: false,
      handle: normalized,
      error: 'Keep your handle within 16 characters.',
    };
  }
  if (!HANDLE_REGEX.test(normalized)) {
    return {
      ok: false,
      handle: normalized,
      error: 'Use letters, numbers, spaces, dots, hyphens, or underscores.',
    };
  }
  return { ok: true, handle: normalized, error: null };
}

export function collectionNameForMode(mode: Mode): string {
  return `leaderboards_${mode}`;
}

interface FirestoreValue {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
}

interface FirestoreDocument {
  name?: string;
  fields?: Record<string, FirestoreValue>;
}

function readStringField(fields: Record<string, FirestoreValue>, key: string): string | null {
  const val = fields[key]?.stringValue;
  return typeof val === 'string' ? val : null;
}

function readNumberField(fields: Record<string, FirestoreValue>, key: string): number | null {
  const f = fields[key];
  if (!f) return null;
  if (typeof f.integerValue === 'string') {
    const parsed = Number(f.integerValue);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (typeof f.doubleValue === 'number' && Number.isFinite(f.doubleValue)) {
    return f.doubleValue;
  }
  return null;
}

function parseFirestoreDocument(doc: FirestoreDocument, expectedMode: Mode): LeaderboardEntry | null {
  if (!doc.name || !doc.fields) {
    return null;
  }
  const parts = doc.name.split('/');
  const uid = parts[parts.length - 1] ?? '';
  if (!uid) {
    return null;
  }
  const handle = readStringField(doc.fields, 'handle');
  const modeRaw = readStringField(doc.fields, 'mode');
  const score = readNumberField(doc.fields, 'score');
  const clears = readNumberField(doc.fields, 'clears');
  const misses = readNumberField(doc.fields, 'misses');
  const accuracy = readNumberField(doc.fields, 'accuracy');
  const elapsedSeconds = readNumberField(doc.fields, 'elapsedSeconds');
  const updatedAt = readStringField(doc.fields, 'updatedAt') ?? '';

  if (
    !handle ||
    modeRaw !== expectedMode ||
    score === null ||
    clears === null ||
    misses === null ||
    accuracy === null ||
    elapsedSeconds === null ||
    score < 0 ||
    clears < 0 ||
    score > clears * 30
  ) {
    return null;
  }

  return {
    uid,
    handle,
    mode: expectedMode,
    score: Math.floor(score),
    clears: Math.floor(clears),
    misses: Math.floor(misses),
    accuracy: Math.max(0, Math.min(100, Math.floor(accuracy))),
    elapsedSeconds: Math.max(0, elapsedSeconds),
    updatedAt,
  };
}

async function fetchWithTimeout(
  fetchImpl: FetchLike,
  url: string,
  init: RequestInit,
  timeoutMs: number = REQUEST_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export class FirebaseLeaderboardService {
  private readonly config: FirebaseConfig;
  private readonly fetchImpl: FetchLike;

  constructor(
    config: FirebaseConfig = getFirebaseConfig(),
    fetchImpl: FetchLike = (input, init) => fetch(input, init),
  ) {
    this.config = config;
    this.fetchImpl = fetchImpl;
  }

  isConfigured(): boolean {
    return isLeaderboardConfigured(this.config);
  }

  async ensureSession(
    currentSession: FirebaseSession | null,
    nowMs: number = Date.now(),
  ): Promise<FirebaseSession | null> {
    if (!this.isConfigured()) {
      return null;
    }

    if (currentSession && currentSession.expiresAtMs - 60_000 > nowMs) {
      return currentSession;
    }

    if (currentSession?.refreshToken) {
      const refreshed = await this.refreshIdToken(currentSession.refreshToken, nowMs);
      if (refreshed) {
        return refreshed;
      }
    }

    return this.signUpAnonymously(nowMs);
  }

  private async signUpAnonymously(nowMs: number): Promise<FirebaseSession | null> {
    const url = `https://identitytoolkit.googleapis.com/v1/accounts:signUp?key=${encodeURIComponent(this.config.apiKey)}`;
    const res = await fetchWithTimeout(this.fetchImpl, url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ returnSecureToken: true }),
    });
    if (!res.ok) {
      throw new Error(`Anonymous auth failed (${res.status})`);
    }
    const json = (await res.json()) as {
      localId?: string;
      idToken?: string;
      refreshToken?: string;
      expiresIn?: string;
    };
    if (!json.localId || !json.idToken || !json.refreshToken) {
      throw new Error('Malformed anonymous auth response');
    }
    const expiresSec = Number(json.expiresIn ?? '3600');
    return {
      uid: json.localId,
      idToken: json.idToken,
      refreshToken: json.refreshToken,
      expiresAtMs: nowMs + (Number.isFinite(expiresSec) ? expiresSec : 3600) * 1000,
    };
  }

  private async refreshIdToken(
    refreshToken: string,
    nowMs: number,
  ): Promise<FirebaseSession | null> {
    try {
      const url = `https://securetoken.googleapis.com/v1/token?key=${encodeURIComponent(this.config.apiKey)}`;
      const res = await fetchWithTimeout(this.fetchImpl, url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: `grant_type=refresh_token&refresh_token=${encodeURIComponent(refreshToken)}`,
      });
      if (!res.ok) {
        return null;
      }
      const json = (await res.json()) as {
        user_id?: string;
        id_token?: string;
        refresh_token?: string;
        expires_in?: string;
      };
      if (!json.user_id || !json.id_token || !json.refresh_token) {
        return null;
      }
      const expiresSec = Number(json.expires_in ?? '3600');
      return {
        uid: json.user_id,
        idToken: json.id_token,
        refreshToken: json.refresh_token,
        expiresAtMs: nowMs + (Number.isFinite(expiresSec) ? expiresSec : 3600) * 1000,
      };
    } catch {
      return null;
    }
  }

  async fetchStandings(mode: Mode, limit: number = 50): Promise<LeaderboardFetchResult> {
    if (!this.isConfigured()) {
      return {
        ok: false,
        configured: false,
        entries: [],
        error: 'Global leaderboard is not configured yet.',
      };
    }

    try {
      const collectionId = collectionNameForMode(mode);
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(this.config.projectId)}/databases/(default)/documents:runQuery?key=${encodeURIComponent(this.config.apiKey)}`;
      const res = await fetchWithTimeout(this.fetchImpl, url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId }],
            orderBy: [{ field: { fieldPath: 'score' }, direction: 'DESCENDING' }],
            limit,
          },
        }),
      });

      if (!res.ok) {
        return {
          ok: false,
          configured: true,
          entries: [],
          error: `Unable to reach leaderboard (${res.status}).`,
        };
      }

      const rows = (await res.json()) as { document?: FirestoreDocument }[];
      const entries: LeaderboardEntry[] = [];
      if (Array.isArray(rows)) {
        for (const row of rows) {
          if (row.document) {
            const parsed = parseFirestoreDocument(row.document, mode);
            if (parsed) {
              entries.push(parsed);
            }
          }
        }
      }

      return {
        ok: true,
        configured: true,
        entries,
        error: null,
      };
    } catch (err) {
      const message =
        err instanceof Error && err.name === 'AbortError'
          ? 'Leaderboard request timed out.'
          : 'Offline or unable to reach global standings.';
      return {
        ok: false,
        configured: true,
        entries: [],
        error: message,
      };
    }
  }

  async submitScore(
    submission: PendingLeaderboardSubmission,
    currentSession: FirebaseSession | null,
    nowMs: number = Date.now(),
  ): Promise<LeaderboardSubmitResult> {
    if (!this.isConfigured()) {
      return {
        ok: false,
        configured: false,
        skippedReason: 'not_configured',
        session: currentSession,
        error: 'Global leaderboard is not configured yet.',
      };
    }

    const handleCheck = validateHandle(submission.handle);
    if (!handleCheck.ok) {
      return {
        ok: false,
        configured: true,
        skippedReason: 'invalid_handle',
        session: currentSession,
        error: handleCheck.error,
      };
    }

    const score = Math.floor(submission.score);
    const clears = Math.floor(submission.clears);
    if (score < 0 || clears < 0 || score > clears * 30) {
      return {
        ok: false,
        configured: true,
        skippedReason: 'invalid_score',
        session: currentSession,
        error: 'Score outside valid bounds.',
      };
    }

    let session = currentSession;
    try {
      session = await this.ensureSession(currentSession, nowMs);
      if (!session) {
        return {
          ok: false,
          configured: true,
          session: currentSession,
          error: 'Could not start anonymous player session.',
        };
      }

      const collectionId = collectionNameForMode(submission.mode);
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(this.config.projectId)}/databases/(default)/documents/${collectionId}/${encodeURIComponent(session.uid)}?key=${encodeURIComponent(this.config.apiKey)}`;

      const payload = {
        fields: {
          handle: { stringValue: handleCheck.handle },
          mode: { stringValue: submission.mode },
          score: { integerValue: String(score) },
          clears: { integerValue: String(clears) },
          misses: { integerValue: String(Math.max(0, Math.floor(submission.misses))) },
          accuracy: {
            integerValue: String(Math.max(0, Math.min(100, Math.floor(submission.accuracy)))),
          },
          elapsedSeconds: { doubleValue: Math.max(0, submission.elapsedSeconds) },
          updatedAt: { stringValue: submission.updatedAt },
        },
      };

      let res = await fetchWithTimeout(this.fetchImpl, url, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${session.idToken}`,
        },
        body: JSON.stringify(payload),
      });

      // If existing stored token was rejected (e.g., revoked), refresh once cleanly
      if (res.status === 401) {
        const fresh = await this.signUpAnonymously(nowMs);
        if (fresh) {
          session = fresh;
          res = await fetchWithTimeout(this.fetchImpl, url, {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${session.idToken}`,
            },
            body: JSON.stringify(payload),
          });
        }
      }

      if (!res.ok) {
        // Firestore rule rejects if cloud already holds a strictly higher personal best (403);
        // treat higher-best-already-in-cloud gracefully without blocking future syncs.
        return {
          ok: false,
          configured: true,
          session,
          error: `Could not sync score (${res.status}).`,
        };
      }

      return {
        ok: true,
        configured: true,
        session,
        error: null,
      };
    } catch {
      return {
        ok: false,
        configured: true,
        session,
        error: 'Offline. Score queued to sync later.',
      };
    }
  }
}
