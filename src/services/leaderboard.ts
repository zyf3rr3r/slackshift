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
export type AppCheckTokenProvider = () => Promise<string | null>;

const HANDLE_REGEX = /^[A-Za-z0-9 _.-]{3,16}$/;
const REQUEST_TIMEOUT_MS = 8000;
const MAX_CLEARS = 2000;
const MAX_ELAPSED_SECONDS = 14400;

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

export function maxPossibleScoreForClears(clears: number): number {
  const safe = Math.floor(clears);
  if (safe <= 0) return 0;
  if (safe <= 4) {
    return safe * 40;
  }
  return safe * 155;
}

export function isValidScoreSubmission(sub: {
  readonly mode: Mode;
  readonly score: number;
  readonly clears: number;
  readonly misses: number;
  readonly accuracy: number;
  readonly elapsedSeconds: number;
}): boolean {
  const score = Math.floor(sub.score);
  const clears = Math.floor(sub.clears);
  const misses = Math.floor(sub.misses);
  const accuracy = Math.floor(sub.accuracy);
  const elapsed = sub.elapsedSeconds;

  if (
    !Number.isFinite(score) ||
    !Number.isFinite(clears) ||
    !Number.isFinite(misses) ||
    !Number.isFinite(accuracy) ||
    !Number.isFinite(elapsed)
  ) {
    return false;
  }

  if (clears < 1 || clears > MAX_CLEARS || score < 10 || score > maxPossibleScoreForClears(clears)) {
    return false;
  }

  const maxMisses = sub.mode === 'practice' ? MAX_CLEARS : 4 + Math.floor(clears / 2);
  if (misses < 0 || misses > maxMisses) {
    return false;
  }

  if (accuracy < 0 || accuracy > 100) {
    return false;
  }

  const attempts = clears + misses;
  const minElapsed = clears * 0.4 + misses * 1.7;
  if (attempts <= 0 || elapsed < minElapsed || elapsed > MAX_ELAPSED_SECONDS) {
    return false;
  }

  const expectedAccuracy = (100 * clears) / attempts;
  if (Math.abs(accuracy - expectedAccuracy) > 1.0) {
    return false;
  }

  return true;
}

interface FirestoreValue {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
  timestampValue?: string;
}

interface FirestoreDocument {
  name?: string;
  fields?: Record<string, FirestoreValue>;
}

function readStringField(fields: Record<string, FirestoreValue>, key: string): string | null {
  const val = fields[key]?.stringValue;
  return typeof val === 'string' ? val : null;
}

function readTimestampOrStringField(
  fields: Record<string, FirestoreValue>,
  key: string,
): string | null {
  const f = fields[key];
  if (!f) return null;
  if (typeof f.timestampValue === 'string') return f.timestampValue;
  if (typeof f.stringValue === 'string') return f.stringValue;
  return null;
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
  const updatedAt = readTimestampOrStringField(doc.fields, 'updatedAt') ?? '';

  if (
    !handle ||
    modeRaw !== expectedMode ||
    score === null ||
    clears === null ||
    misses === null ||
    accuracy === null ||
    elapsedSeconds === null ||
    !isValidScoreSubmission({
      mode: expectedMode,
      score,
      clears,
      misses,
      accuracy,
      elapsedSeconds,
    })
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
  private readonly getAppCheckToken?: AppCheckTokenProvider;

  constructor(
    config: FirebaseConfig = getFirebaseConfig(),
    fetchImpl: FetchLike = (input, init) => fetch(input, init),
    getAppCheckToken?: AppCheckTokenProvider,
  ) {
    this.config = config;
    this.fetchImpl = fetchImpl;
    this.getAppCheckToken = getAppCheckToken;
  }

  isConfigured(): boolean {
    return isLeaderboardConfigured(this.config);
  }

  getConfig(): FirebaseConfig {
    return this.config;
  }

  async performRequest(url: string, init: RequestInit): Promise<Response> {
    return fetchWithTimeout(this.fetchImpl, url, init);
  }

  async recoverSession(
    session: FirebaseSession | null,
    nowMs: number = Date.now(),
  ): Promise<FirebaseSession | null> {
    if (!this.isConfigured()) {
      return null;
    }
    const refreshed = session?.refreshToken
      ? await this.refreshIdToken(session.refreshToken, nowMs)
      : null;
    if (refreshed) {
      return refreshed;
    }
    try {
      return await this.signUpAnonymously(nowMs);
    } catch {
      return null;
    }
  }

  async buildHeaders(base: Record<string, string>): Promise<Record<string, string>> {
    const headers: Record<string, string> = {
      ...base,
      'X-Goog-Api-Key': this.config.apiKey,
    };
    if (this.getAppCheckToken) {
      try {
        const token = await this.getAppCheckToken();
        if (token) {
          headers['X-Firebase-AppCheck'] = token;
        }
      } catch {
        // Proceed without header if App Check provider is unavailable on device
      }
    }
    return headers;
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
    const url = 'https://identitytoolkit.googleapis.com/v1/accounts:signUp';
    const res = await fetchWithTimeout(this.fetchImpl, url, {
      method: 'POST',
      headers: await this.buildHeaders({ 'Content-Type': 'application/json' }),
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
      const url = 'https://securetoken.googleapis.com/v1/token';
      const res = await fetchWithTimeout(this.fetchImpl, url, {
        method: 'POST',
        headers: await this.buildHeaders({
          'Content-Type': 'application/x-www-form-urlencoded',
        }),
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
      const safeLimit = Math.max(1, Math.min(50, Math.floor(limit)));
      const collectionId = collectionNameForMode(mode);
      const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(this.config.projectId)}/databases/(default)/documents:runQuery`;
      const res = await fetchWithTimeout(this.fetchImpl, url, {
        method: 'POST',
        headers: await this.buildHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId }],
            orderBy: [{ field: { fieldPath: 'score' }, direction: 'DESCENDING' }],
            limit: safeLimit,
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

    if (!isValidScoreSubmission(submission)) {
      return {
        ok: false,
        configured: true,
        skippedReason: 'invalid_score',
        session: currentSession,
        error: 'Score outside valid bounds.',
      };
    }

    const score = Math.floor(submission.score);
    const clears = Math.floor(submission.clears);
    const misses = Math.max(0, Math.floor(submission.misses));
    const accuracy = Math.max(0, Math.min(100, Math.floor(submission.accuracy)));
    const elapsedSeconds = Math.max(0, submission.elapsedSeconds);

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
      const commitUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(this.config.projectId)}/databases/(default)/documents:commit`;

      const sendCommit = async (activeSession: FirebaseSession): Promise<Response> => {
        const docName = `projects/${this.config.projectId}/databases/(default)/documents/${collectionId}/${activeSession.uid}`;
        const body = {
          writes: [
            {
              update: {
                name: docName,
                fields: {
                  handle: { stringValue: handleCheck.handle },
                  mode: { stringValue: submission.mode },
                  score: { integerValue: String(score) },
                  clears: { integerValue: String(clears) },
                  misses: { integerValue: String(misses) },
                  accuracy: { integerValue: String(accuracy) },
                  elapsedSeconds: { doubleValue: elapsedSeconds },
                },
              },
              updateTransforms: [
                {
                  fieldPath: 'updatedAt',
                  setToServerValue: 'REQUEST_TIME',
                },
              ],
            },
          ],
        };

        return fetchWithTimeout(this.fetchImpl, commitUrl, {
          method: 'POST',
          headers: await this.buildHeaders({
            'Content-Type': 'application/json',
            Authorization: `Bearer ${activeSession.idToken}`,
          }),
          body: JSON.stringify(body),
        });
      };

      let res = await sendCommit(session);

      // On 401, refresh token first to preserve uid, then fall back to new anon signup and rebuild doc path
      if (res.status === 401) {
        const refreshed = session.refreshToken
          ? await this.refreshIdToken(session.refreshToken, nowMs)
          : null;
        const recovered = refreshed ?? (await this.signUpAnonymously(nowMs));
        if (recovered) {
          session = recovered;
          res = await sendCommit(session);
        }
      }

      if (!res.ok) {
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
