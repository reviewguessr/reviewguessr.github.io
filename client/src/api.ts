import type {
  CluePayload,
  DailyResponse,
  EndlessResponse,
  GuessResponse,
  LeaderboardResponse,
  LeaderboardScope,
  SearchGameItem,
  SupportedLang,
} from './types';

const SESSION_STORAGE_KEY = 'rg_session_id';

/** The server answered, but with an error. Anything else thrown here means it did not answer. */
export class ApiError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

/**
 * Prefixes relative API paths with VITE_API_URL when deployed cross-origin (GitHub Pages -> Render).
 */
export function apiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE}${normalized}`;
}

function generateClientUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `rg_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

export function getOrCreateClientSessionId(): string {
  try {
    let sid = localStorage.getItem(SESSION_STORAGE_KEY);
    if (!sid || !/^[a-zA-Z0-9_-]{12,64}$/.test(sid)) {
      sid = generateClientUuid();
      localStorage.setItem(SESSION_STORAGE_KEY, sid);
    }
    return sid;
  } catch {
    return generateClientUuid();
  }
}

export function saveSessionId(sid: string | undefined): void {
  if (!sid) return;
  try {
    localStorage.setItem(SESSION_STORAGE_KEY, sid);
  } catch {
    // ignore storage errors
  }
}

function buildHeaders(json = false): Record<string, string> {
  const headers: Record<string, string> = {
    'X-Session-Id': getOrCreateClientSessionId(),
  };
  if (json) headers['Content-Type'] = 'application/json';
  return headers;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Fetch wrapper with Render Free cold-start resilience:
 * Auto-retries up to 2 times on network errors or HTTP 502/503/504 responses.
 * Pass retryNetworkErrors=false for calls that must not run twice: the server may have handled the
 * first one even though its answer got lost.
 */
async function fetchWithRetry(
  url: string,
  init: RequestInit,
  maxRetries = 2,
  retryNetworkErrors = true
): Promise<Response> {
  let attempt = 0;
  let lastError: unknown = null;

  while (attempt <= maxRetries) {
    try {
      const res = await fetch(url, init);
      if ((res.status === 502 || res.status === 503 || res.status === 504) && attempt < maxRetries) {
        attempt++;
        await sleep(2500 * attempt);
        continue;
      }
      return res;
    } catch (err) {
      lastError = err;
      if (retryNetworkErrors && attempt < maxRetries) {
        attempt++;
        await sleep(2500 * attempt);
        continue;
      }
      throw err;
    }
  }

  throw lastError instanceof Error ? lastError : new Error('Network error');
}

function normalizeClue(clue: CluePayload): CluePayload {
  if (clue.type === 'screenshot') {
    return { ...clue, imageUrl: apiUrl(clue.imageUrl) };
  }
  return clue;
}

export async function fetchDaily(lang: SupportedLang): Promise<DailyResponse> {
  const res = await fetchWithRetry(
    apiUrl(`/api/daily?lang=${lang}`),
    {
      headers: buildHeaders(),
    },
    2
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Request failed' }));
    throw new ApiError(err.error || `HTTP ${res.status}`, res.status);
  }
  const data = (await res.json()) as DailyResponse;
  saveSessionId(data.sessionId);
  return data;
}

export async function fetchEndless(lang: SupportedLang): Promise<EndlessResponse> {
  const res = await fetchWithRetry(
    apiUrl(`/api/endless?lang=${lang}`),
    {
      headers: buildHeaders(),
    },
    2
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Request failed' }));
    throw new ApiError(err.error || `HTTP ${res.status}`, res.status);
  }
  const data = (await res.json()) as EndlessResponse;
  saveSessionId(data.sessionId);
  if (Array.isArray(data.clues)) {
    data.clues = data.clues.map(normalizeClue);
  }
  return data;
}

export async function submitGuess(params: {
  roundToken: string;
  guessedAppId?: number;
  skip?: boolean;
  attemptNumber: number;
}): Promise<GuessResponse> {
  const res = await fetchWithRetry(
    apiUrl('/api/guess'),
    {
      method: 'POST',
      headers: buildHeaders(true),
      body: JSON.stringify(params),
    },
    1,
    false
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Guess failed' }));
    throw new ApiError(err.error || `HTTP ${res.status}`, res.status);
  }
  const data = (await res.json()) as GuessResponse;
  if (data.unlockedClue) {
    data.unlockedClue = normalizeClue(data.unlockedClue);
  }
  return data;
}

export async function fetchCluesUpTo(roundToken: string, upToClue: number): Promise<CluePayload[]> {
  const res = await fetchWithRetry(
    apiUrl('/api/clues'),
    {
      method: 'POST',
      headers: buildHeaders(true),
      body: JSON.stringify({ roundToken, upToClue }),
    },
    1
  );
  if (!res.ok) return [];
  const data = (await res.json()) as { clues: CluePayload[] };
  return (data.clues ?? []).map(normalizeClue);
}

export async function searchSteamGames(
  q: string,
  excludeAppIds: number[]
): Promise<SearchGameItem[]> {
  const qs = new URLSearchParams({ q, limit: '8' });
  if (excludeAppIds.length > 0) {
    qs.set('exclude', excludeAppIds.join(','));
  }
  const res = await fetch(apiUrl(`/api/games/search?${qs.toString()}`), {
    headers: buildHeaders(),
  });
  if (!res.ok) return [];
  const data = (await res.json()) as { results: SearchGameItem[] };
  return data.results ?? [];
}

export async function reportReview(params: {
  roundToken: string;
  reason?: string;
}): Promise<boolean> {
  const res = await fetch(apiUrl('/api/report'), {
    method: 'POST',
    headers: buildHeaders(true),
    body: JSON.stringify(params),
  });
  return res.ok;
}

export async function fetchLeaderboard(
  scope: LeaderboardScope,
  activeLang: SupportedLang
): Promise<LeaderboardResponse> {
  const qs = new URLSearchParams({ lang: scope, activeLang });
  const res = await fetchWithRetry(
    apiUrl(`/api/leaderboard?${qs.toString()}`),
    {
      headers: buildHeaders(),
    },
    1
  );
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Leaderboard unavailable' }));
    throw new ApiError(err.error || `HTTP ${res.status}`, res.status);
  }
  const data = (await res.json()) as LeaderboardResponse;
  saveSessionId(data.sessionId);
  return data;
}

export async function updateNickname(params: {
  nickname: string;
  scope: LeaderboardScope;
  activeLang: SupportedLang;
}): Promise<{ nickname: string; leaderboard: LeaderboardResponse }> {
  const res = await fetchWithRetry(apiUrl('/api/leaderboard/nickname'), {
    method: 'POST',
    headers: buildHeaders(true),
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({ error: 'Failed to save nickname' }));
  if (!res.ok) {
    throw new ApiError(data.error || `HTTP ${res.status}`, res.status);
  }
  return data as { nickname: string; leaderboard: LeaderboardResponse };
}

export async function deleteMyData(): Promise<void> {
  const res = await fetch(apiUrl('/api/privacy/delete-my-data'), {
    method: 'POST',
    headers: buildHeaders(true),
    body: JSON.stringify({}),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: 'Failed to delete data' }));
    throw new ApiError(err.error || `HTTP ${res.status}`, res.status);
  }
}
