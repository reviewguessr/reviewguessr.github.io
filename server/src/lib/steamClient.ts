export interface SteamReviewItem {
  recommendationid: string;
  language?: string;
  review: string;
  timestamp_created: number;
  voted_up: boolean;
  votes_up: number;
  votes_funny: number;
  author?: {
    playtime_forever?: number;
    playtime_at_review?: number;
  };
}

export interface SteamReviewsPage {
  success: number;
  cursor: string;
  reviews: SteamReviewItem[];
  /** All reviews matching the request, not just this page */
  totalMatching: number;
}

export interface SteamAppDetails {
  appid: number;
  name: string;
  type: string;
  developers: string[];
  publishers: string[];
  releaseYear: number | null;
  genres: string[];
  headerImage: string | null;
  screenshotUrl: string | null;
  priceFormatted: string | null;
  discountPercent: number;
  isFree: boolean;
  isAdultOnly: boolean;
}

export interface SteamChartEntry {
  appid: number;
  rank: number;
  concurrentInGame?: number;
  peakInGame?: number;
}

export interface SteamSpyGameEntry {
  appid: number;
  name: string;
  positive: number;
  negative: number;
  owners?: string;
  ccu?: number;
  developer?: string;
}

export interface SteamStoreSearchItem {
  appid: number;
  name: string;
}

const USER_AGENT = 'ReviewGuessr/1.0 (https://reviewguessr.github.io; Steam review guessing game)';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Serialized rate limiter with minimum interval between requests.
 */
class SerialRateLimiter {
  private chain: Promise<void> = Promise.resolve();
  private lastRequestAt = 0;
  private readonly minIntervalMs: number;

  constructor(minIntervalMs: number) {
    this.minIntervalMs = minIntervalMs;
  }

  async schedule<T>(fn: () => Promise<T>): Promise<T> {
    let release!: () => void;
    const prev = this.chain;
    this.chain = new Promise<void>((resolve) => {
      release = resolve;
    });

    await prev;
    try {
      const now = Date.now();
      const wait = Math.max(0, this.minIntervalMs - (now - this.lastRequestAt));
      if (wait > 0) {
        await sleep(wait);
      }
      this.lastRequestAt = Date.now();
      return await fn();
    } finally {
      release();
    }
  }
}

/**
 * Concurrency semaphore with gentle spacing for api.steampowered.com IUserReviewsService (2-3 concurrent).
 */
class ConcurrencyLimiter {
  private active = 0;
  private queue: Array<() => void> = [];
  private lastStart = 0;
  private readonly maxConcurrent: number;
  private readonly staggerMs: number;

  constructor(maxConcurrent: number, staggerMs: number) {
    this.maxConcurrent = maxConcurrent;
    this.staggerMs = staggerMs;
  }

  async schedule<T>(fn: () => Promise<T>): Promise<T> {
    if (this.active >= this.maxConcurrent) {
      await new Promise<void>((resolve) => this.queue.push(resolve));
    }
    this.active++;
    try {
      const now = Date.now();
      const wait = Math.max(0, this.staggerMs - (now - this.lastStart));
      if (wait > 0) await sleep(wait);
      this.lastStart = Date.now();
      return await fn();
    } finally {
      this.active--;
      const next = this.queue.shift();
      if (next) next();
    }
  }
}

// Strict 1 req/sec for store.steampowered.com
const storeLimiter = new SerialRateLimiter(1050);
// Safe concurrency of 3 for api.steampowered.com IUserReviewsService
const reviewsApiLimiter = new ConcurrencyLimiter(3, 180);
// SteamSpy rate limits: 1 req/60s for request=all, 1 req/sec otherwise
const steamSpyGeneralLimiter = new SerialRateLimiter(1150);
const steamSpyAllLimiter = new SerialRateLimiter(61_500);

type LimiterKind = 'store' | 'reviews_api' | 'steamspy' | 'steamspy_all' | 'none';

async function runWithLimiter<T>(kind: LimiterKind, fn: () => Promise<T>): Promise<T> {
  switch (kind) {
    case 'store':
      return storeLimiter.schedule(fn);
    case 'reviews_api':
      return reviewsApiLimiter.schedule(fn);
    case 'steamspy':
      return steamSpyGeneralLimiter.schedule(fn);
    case 'steamspy_all':
      return steamSpyAllLimiter.schedule(fn);
    default:
      return fn();
  }
}

async function fetchJsonWithBackoff<T>(
  url: string,
  limiter: LimiterKind,
  maxRetries = 4,
  timeoutMs = 15000
): Promise<T | null> {
  let attempt = 0;
  while (attempt <= maxRetries) {
    const doFetch = async () => {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), timeoutMs);
      try {
        return await fetch(url, {
          headers: {
            'User-Agent': USER_AGENT,
            Accept: 'application/json',
          },
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeout);
      }
    };

    try {
      const res = await runWithLimiter(limiter, doFetch);

      if (res.status === 429 || (res.status >= 500 && res.status < 600)) {
        attempt++;
        if (attempt > maxRetries) return null;
        const backoffMs =
          Math.min(35000, 2000 * Math.pow(2, attempt - 1)) + Math.floor(Math.random() * 500);
        await sleep(backoffMs);
        continue;
      }

      if (!res.ok) {
        return null;
      }

      return (await res.json()) as T;
    } catch {
      attempt++;
      if (attempt > maxRetries) return null;
      await sleep(1500 * attempt);
    }
  }
  return null;
}

/** `purchase_type` is numeric here. The string 'all' silently means 0: no reviews of free games. */
const PURCHASE_TYPE_ALL = 1;
/** Without `day_range` this API only returns the last 30 days; 0 means all time. */
const DAY_RANGE_ALL_TIME = 0;

/**
 * Fetch official Steam reviews JSON page via Valve's IUserReviewsService Web API.
 */
export async function fetchSteamReviewsPage(params: {
  appid: number;
  language: 'english' | 'turkish';
  cursor?: string;
  /** Only reviews of the last N days; leave out for all time */
  dayRange?: number;
  numPerPage?: number;
}): Promise<SteamReviewsPage | null> {
  const inputPayload: Record<string, unknown> = {
    appid: params.appid,
    languages: [params.language],
    filter: 'all',
    num_per_page: params.numPerPage ?? 100,
    purchase_type: PURCHASE_TYPE_ALL,
    day_range: params.dayRange ?? DAY_RANGE_ALL_TIME,
    cursor: params.cursor ?? '*',
  };

  const qs = new URLSearchParams({ input_json: JSON.stringify(inputPayload) });
  const url = `https://api.steampowered.com/IUserReviewsService/GetAppReviews/v1/?${qs.toString()}`;
  const data = await fetchJsonWithBackoff<{
    response?: {
      cursor?: string;
      reviews?: SteamReviewItem[];
      total_matching?: number;
    };
  }>(url, 'reviews_api');

  if (!data?.response) {
    return null;
  }
  // Steam leaves the list out when nothing matches
  const reviews = data.response.reviews ?? [];

  const langMatched = reviews.filter(
    (r) => !r.language || r.language.toLowerCase() === params.language
  );

  return {
    success: 1,
    cursor: data?.response?.cursor ?? '',
    reviews: langMatched,
    totalMatching: data?.response?.total_matching ?? reviews.length,
  };
}

/**
 * Fetch official Steam appdetails JSON for a single appid (1 req/sec rate limit).
 */
export async function fetchSteamAppDetails(appid: number): Promise<SteamAppDetails | null> {
  const url = `https://store.steampowered.com/api/appdetails?appids=${appid}&l=english&cc=us`;
  const raw = await fetchJsonWithBackoff<Record<string, { success: boolean; data?: any }>>(
    url,
    'store'
  );
  const entry = raw?.[String(appid)];
  if (!entry?.success || !entry.data) {
    return null;
  }

  const d = entry.data;
  const type = typeof d.type === 'string' ? d.type.toLowerCase() : 'unknown';

  // Detect adult-only content descriptor (Steam descriptor ID 3 = Adult Only Sexual Content)
  const contentDescriptorIds: number[] = Array.isArray(d.content_descriptors?.ids)
    ? d.content_descriptors.ids
    : [];
  const isAdultOnly = contentDescriptorIds.includes(3);

  let releaseYear: number | null = null;
  const dateStr = d.release_date?.date;
  if (typeof dateStr === 'string') {
    const m = dateStr.match(/\b(19\d{2}|20\d{2})\b/);
    if (m) releaseYear = Number(m[1]);
  }

  const genres: string[] = [];
  if (Array.isArray(d.genres)) {
    for (const g of d.genres) {
      if (typeof g?.description === 'string' && !genres.includes(g.description)) {
        genres.push(g.description);
      }
      if (genres.length >= 3) break;
    }
  }
  if (genres.length < 3 && Array.isArray(d.categories)) {
    const interesting = [
      'Single-player',
      'Multi-player',
      'Co-op',
      'Online Co-op',
      'PvP',
      'VR Supported',
    ];
    for (const c of d.categories) {
      if (
        typeof c?.description === 'string' &&
        interesting.includes(c.description) &&
        !genres.includes(c.description)
      ) {
        genres.push(c.description);
      }
      if (genres.length >= 3) break;
    }
  }

  let screenshotUrl: string | null = null;
  if (Array.isArray(d.screenshots) && d.screenshots.length > 0) {
    const chosen = d.screenshots[Math.min(1, d.screenshots.length - 1)] ?? d.screenshots[0];
    screenshotUrl = chosen?.path_thumbnail || chosen?.path_full || null;
  }

  const isFree = Boolean(d.is_free);
  let priceFormatted: string | null = isFree ? 'Free to Play' : null;
  let discountPercent = 0;

  if (!isFree && d.price_overview) {
    priceFormatted = d.price_overview.final_formatted ?? null;
    discountPercent = Number(d.price_overview.discount_percent ?? 0);
  }

  const developers = Array.isArray(d.developers)
    ? d.developers.filter((x: unknown): x is string => typeof x === 'string')
    : [];
  const publishers = Array.isArray(d.publishers)
    ? d.publishers.filter((x: unknown): x is string => typeof x === 'string')
    : [];

  return {
    appid,
    name: typeof d.name === 'string' ? d.name : String(appid),
    type,
    developers,
    publishers,
    releaseYear,
    genres: genres.slice(0, 3),
    headerImage: typeof d.header_image === 'string' ? d.header_image : null,
    screenshotUrl,
    priceFormatted,
    discountPercent,
    isFree,
    isAdultOnly,
  };
}

export interface StoreItemSummary {
  appid: number;
  name: string;
  /** False for DLC, software, soundtracks and videos */
  isGame: boolean;
  isAdultOnly: boolean;
  /** Reviews in all languages */
  totalReviews: number;
  /** Reviews in the requested language; null when Steam leaves it out, which does not mean zero */
  languageReviews: number | null;
}

const STORE_ITEMS_PER_REQUEST = 100;

/** Name, type and review counts of many apps at once, from the API behind Steam's own store pages. */
export async function fetchStoreItems(
  appids: number[],
  language: 'english' | 'turkish' = 'english'
): Promise<Map<number, StoreItemSummary>> {
  const out = new Map<number, StoreItemSummary>();
  for (let i = 0; i < appids.length; i += STORE_ITEMS_PER_REQUEST) {
    const input = {
      ids: appids.slice(i, i + STORE_ITEMS_PER_REQUEST).map((appid) => ({ appid })),
      context: { language, country_code: 'US' },
      data_request: { include_basic_info: true, include_reviews: true },
    };
    const qs = new URLSearchParams({ input_json: JSON.stringify(input) });
    const data = await fetchJsonWithBackoff<{
      response?: {
        store_items?: Array<{
          appid?: number;
          success?: number;
          name?: string;
          type?: number;
          content_descriptorids?: number[];
          reviews?: {
            summary_filtered?: { review_count?: number };
            summary_language_specific?: { review_count?: number };
          };
        }>;
      };
    }>(`https://api.steampowered.com/IStoreBrowseService/GetItems/v1/?${qs}`, 'reviews_api');

    for (const item of data?.response?.store_items ?? []) {
      if (item.success !== 1 || !item.appid || !item.name) continue;
      out.set(item.appid, {
        appid: item.appid,
        name: item.name,
        isGame: item.type === 0,
        isAdultOnly: (item.content_descriptorids ?? []).includes(3),
        totalReviews: item.reviews?.summary_filtered?.review_count ?? 0,
        languageReviews: item.reviews?.summary_language_specific?.review_count ?? null,
      });
    }
  }
  return out;
}

/** How many reviews each game has in one language. Games Steam gives no answer for are left out. */
export async function fetchReviewCounts(
  appids: number[],
  language: 'english' | 'turkish'
): Promise<Map<number, number>> {
  const counts = new Map<number, number>();
  for (const [appid, item] of await fetchStoreItems(appids, language)) {
    if (item.languageReviews !== null) counts.set(appid, item.languageReviews);
  }
  // The store API skips the language count for some games, among them big ones like eFootball
  await Promise.all(
    appids
      .filter((appid) => !counts.has(appid))
      .map(async (appid) => {
        const page = await fetchSteamReviewsPage({ appid, language, numPerPage: 1 });
        if (page) counts.set(appid, page.totalMatching);
      })
  );
  return counts;
}

/** Appids of Steam's official monthly "top new releases" lists, newest month first. */
export async function fetchMonthlyTopReleases(
  months: number,
  now: Date = new Date()
): Promise<number[]> {
  const appids = new Set<number>();
  for (let i = 0; i < months; i++) {
    const monthStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1) / 1000;
    const qs = new URLSearchParams({ input_json: JSON.stringify({ rtime_month: monthStart }) });
    const data = await fetchJsonWithBackoff<{
      response?: { top_combined_app_and_dlc_releases?: Array<{ appid?: number }> };
    }>(
      `https://api.steampowered.com/ISteamChartsService/GetMonthTopAppReleases/v1/?${qs}`,
      'reviews_api',
      2
    );
    for (const r of data?.response?.top_combined_app_and_dlc_releases ?? []) {
      if (r.appid) appids.add(r.appid);
    }
  }
  return Array.from(appids);
}

/**
 * Official Steam Charts: Top 100 Most Played Games.
 */
export async function fetchSteamChartsMostPlayed(): Promise<SteamChartEntry[]> {
  const url = 'https://api.steampowered.com/ISteamChartsService/GetMostPlayedGames/v1/';
  const data = await fetchJsonWithBackoff<{
    response?: { ranks?: Array<{ rank: number; appid: number; peak_in_game?: number }> };
  }>(url, 'none', 3);

  const ranks = data?.response?.ranks;
  if (!Array.isArray(ranks)) return [];
  return ranks
    .filter((r) => typeof r.appid === 'number' && r.appid > 0)
    .map((r) => ({
      appid: r.appid,
      rank: r.rank,
      peakInGame: r.peak_in_game,
    }));
}

/**
 * Official Steam Charts: Top Games by Concurrent Players.
 */
export async function fetchSteamChartsConcurrent(): Promise<SteamChartEntry[]> {
  const url = 'https://api.steampowered.com/ISteamChartsService/GetGamesByConcurrentPlayers/v1/';
  const data = await fetchJsonWithBackoff<{
    response?: {
      ranks?: Array<{
        rank: number;
        appid: number;
        concurrent_in_game?: number;
        peak_in_game?: number;
      }>;
    };
  }>(url, 'none', 3);

  const ranks = data?.response?.ranks;
  if (!Array.isArray(ranks)) return [];
  return ranks
    .filter((r) => typeof r.appid === 'number' && r.appid > 0)
    .map((r) => ({
      appid: r.appid,
      rank: r.rank,
      concurrentInGame: r.concurrent_in_game,
      peakInGame: r.peak_in_game,
    }));
}

/**
 * SteamSpy JSON API (respects 1 req/60s for request=all, 1 req/sec otherwise).
 */
export async function fetchSteamSpyList(
  request: 'top100in2weeks' | 'top100forever' | 'all',
  page?: number
): Promise<SteamSpyGameEntry[]> {
  const qs = new URLSearchParams({ request });
  if (request === 'all' && typeof page === 'number') {
    qs.set('page', String(page));
  }
  const url = `https://steamspy.com/api.php?${qs.toString()}`;
  const limiter: LimiterKind = request === 'all' ? 'steamspy_all' : 'steamspy';
  const raw = await fetchJsonWithBackoff<Record<string, any>>(url, limiter, 2, 25000);
  if (!raw || typeof raw !== 'object') return [];

  const entries: SteamSpyGameEntry[] = [];
  for (const val of Object.values(raw)) {
    if (!val || typeof val.appid !== 'number' || typeof val.name !== 'string') continue;
    entries.push({
      appid: val.appid,
      name: val.name,
      positive: Number(val.positive ?? 0),
      negative: Number(val.negative ?? 0),
      owners: typeof val.owners === 'string' ? val.owners : undefined,
      ccu: Number(val.ccu ?? 0),
      developer: typeof val.developer === 'string' ? val.developer : undefined,
    });
  }
  return entries;
}

/**
 * Official Steam Store JSON search supplement (category1=998 = Games only).
 */
export async function fetchSteamStoreSearchJson(
  mode: 'reviews' | 'topsellers',
  start: number,
  count = 50
): Promise<SteamStoreSearchItem[]> {
  const qs = new URLSearchParams({
    category1: '998',
    json: '1',
    start: String(start),
    count: String(count),
  });
  if (mode === 'reviews') {
    qs.set('sort_by', 'Reviews_DESC');
  } else {
    qs.set('filter', 'topsellers');
  }
  const url = `https://store.steampowered.com/search/results/?${qs.toString()}`;
  const raw = await fetchJsonWithBackoff<{ items?: Array<{ name?: string; logo?: string }> }>(
    url,
    'store',
    2
  );
  if (!raw || !Array.isArray(raw.items)) return [];

  const out: SteamStoreSearchItem[] = [];
  for (const item of raw.items) {
    if (typeof item.name !== 'string' || typeof item.logo !== 'string') continue;
    // Extract appid from official Steam CDN logo path .../apps/{appid}/...
    const match = item.logo.match(/\/apps\/(\d+)\//);
    if (!match) continue;
    const appid = Number(match[1]);
    if (Number.isInteger(appid) && appid > 0) {
      out.push({ appid, name: item.name });
    }
  }
  return out;
}

// 5-minute TTL in-memory cache for live player counts (per AppID)
interface PlayerCountCacheEntry {
  playerCount: number | null;
  expiresAt: number;
}

const LIVE_PLAYER_CACHE = new Map<number, PlayerCountCacheEntry>();
const LIVE_PLAYER_TTL_MS = 5 * 60 * 1000;

/**
 * Fetch current live Steam player count with strict 5-minute per-AppID TTL cache.
 */
export async function getLivePlayerCount(appid: number): Promise<number | null> {
  const now = Date.now();
  const cached = LIVE_PLAYER_CACHE.get(appid);
  if (cached && cached.expiresAt > now) {
    return cached.playerCount;
  }

  const url = `https://api.steampowered.com/ISteamUserStats/GetNumberOfCurrentPlayers/v1/?appid=${appid}`;
  const data = await fetchJsonWithBackoff<{
    response?: { result?: number; player_count?: number };
  }>(url, 'none', 2);

  const count =
    data?.response?.result === 1 && typeof data.response.player_count === 'number'
      ? data.response.player_count
      : null;

  LIVE_PLAYER_CACHE.set(appid, {
    playerCount: count,
    expiresAt: now + LIVE_PLAYER_TTL_MS,
  });

  return count;
}

export function clearPlayerCountCache(): void {
  LIVE_PLAYER_CACHE.clear();
}
