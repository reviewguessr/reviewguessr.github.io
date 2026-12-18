import { eq, notInArray } from 'drizzle-orm';
import type { AppDb } from '../db/index.js';
import { games, syncMeta } from '../db/schema.js';
import { CURATED_GAMES, type CuratedGame } from '../data/curatedGames.js';
import {
  fetchMonthlyTopReleases,
  fetchReviewCounts,
  fetchStoreItems,
  fetchSteamChartsConcurrent,
  fetchSteamChartsMostPlayed,
  fetchSteamSpyList,
  fetchSteamStoreSearchJson,
} from '../lib/steamClient.js';
import { foldText } from '../lib/redactor.js';

export const TOP_1000_TARGET = 1000;
export const MIN_REVIEWS_ELIGIBLE = 2000;
/** How far back to read Steam's monthly top releases; SteamSpy knows everything older well */
const TOP_RELEASE_MONTHS = 48;

// Non-game / shovelware / adult-only exclusion patterns
const EXCLUDED_NAME_RE =
  /\b(?:soundtrack|original\s+soundtrack|ost|artbook|art\s+book|dedicated\s+server|server\s+tool|sdk|playtest|demo|benchmark|dlc|season\s+pass|expansion\s+pack|starter\s+pack|upgrade\s+pack|supporter\s+pack|costume\s+pack|skin\s+pack|weapon\s+pack|music\s+pack|wallpaper\s+pack|vr\s+video|hentai|nsfw|porn|erotic|erotica|sex\s+with|furry\s+(?:love|sex|feet|shades|hitler)|strip\s+poker|succubus\s+prison|waifu\s+uncovered|lewd|fetish|milf|bdsm|18\+|adult\s+only|nude\s+patch|boobs|mirror\s+2:\s+project\s+x)\b/i;

// Known non-game Steam tools / utilities / adult-only shovelware appids to skip if discovered
const EXCLUDED_APPIDS = new Set<number>([
  431960, // Wallpaper Engine (utility) — wait: keep if curated, skip only pure utilities below
  250820, // SteamVR
  993090, // Lossless Scaling
  365670, // Blender
  1326190, // Soundpad
  629520, // Soundpad
  1118310, // RetroArch
  719040, // OBS Studio
  1905180, // OBS Studio
  1366800, // Crosshair X
  1493710, // Proton Experimental
  1070560, // Steam Linux Runtime
  1826330, // Proton
  228980, // Steamworks Common Redistributables
  1007, // Steamworks SDK
  243750, // Source SDK Base 2013
  211, // Source SDK
  388080, // Borderless Gaming
  700580, // Aseprite
  431730, // Aseprite
  1009850, // RPG Maker MZ
  363890, // RPG Maker MV
  1533390, // VTube Studio
  1325860, // VTube Studio
  616720, // Live2DViewerEX
  2923300, // Banana (clicker spam)
  3015610, // Cats (clicker spam)
  2784840, // Egg (clicker spam)
]);

const ROMAN_TO_ARABIC: Array<[RegExp, string]> = [
  [/\bXVIII\b/g, '18'],
  [/\bXVII\b/g, '17'],
  [/\bXVI\b/g, '16'],
  [/\bXV\b/g, '15'],
  [/\bXIV\b/g, '14'],
  [/\bXIII\b/g, '13'],
  [/\bXII\b/g, '12'],
  [/\bXI\b/g, '11'],
  [/\bIX\b/g, '9'],
  [/\bVIII\b/g, '8'],
  [/\bVII\b/g, '7'],
  [/\bVI\b/g, '6'],
  [/\bIV\b/g, '4'],
  [/\bIII\b/g, '3'],
  [/\bII\b/g, '2'],
  [/\bV\b/g, '5'],
  [/\bX\b/g, '10'],
  // Only at the end ("Schedule I", "Part I"), elsewhere it is the word "I"
  [/\bI(?=$|:)/g, '1'],
];

const ARABIC_TO_ROMAN: Array<[RegExp, string]> = [
  [/\b2\b/g, 'II'],
  [/\b3\b/g, 'III'],
  [/\b4\b/g, 'IV'],
  [/\b5\b/g, 'V'],
  [/\b6\b/g, 'VI'],
  [/\b7\b/g, 'VII'],
  [/\b8\b/g, 'VIII'],
  [/\b9\b/g, 'IX'],
  [/\b10\b/g, 'X'],
  [/\b11\b/g, 'XI'],
  [/\b12\b/g, 'XII'],
  [/\b13\b/g, 'XIII'],
  [/\b14\b/g, 'XIV'],
  [/\b15\b/g, 'XV'],
  [/\b16\b/g, 'XVI'],
];

const EDITION_SUFFIX_RE =
  /\s*(?:[:\-–—]\s*)?\b(?:game of the year edition|goty edition|goty|definitive edition|special edition|complete edition|enhanced edition|anniversary edition|ultimate edition|legendary edition|director's cut|remastered|redux|intergrade|the final cut|classic|hd remaster|hd edition|deluxe edition|standard edition)\b.*$/i;

const GENERIC_DEV_WORDS = new Set([
  'games', 'game', 'studio', 'studios', 'interactive', 'entertainment', 'software', 'digital',
  'inc', 'llc', 'ltd', 'corp', 'corporation', 'co', 'company', 'publishing', 'works',
  'productions', 'development', 'team', 'group', 'media', 'labs', 'lab', 'limited', 'gmbh',
  'ab', 'sa', 'sro', 'sp', 'zoo', 'bv', 'pty', 'the', 'of', 'and',
]);

/**
 * Auto-generates smart search aliases from a Steam game title while preserving hand-crafted aliases.
 * - Strips ® / ™ / ©
 * - Generates Roman <-> Arabic numeral variants (III <-> 3, IV <-> 4, etc.)
 * - Splits subtitles before : or -
 * - Strips common edition suffixes
 * - Adds punctuation-stripped form
 */
export function generateSmartAliases(name: string, existingAliases: string[] = []): string[] {
  const result = new Set<string>();
  const add = (val: string) => {
    const cleaned = val
      .replace(/[®™©]/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
    if (cleaned.length >= 2) {
      result.add(cleaned);
    }
  };

  // Always preserve hand-crafted aliases first
  for (const a of existingAliases) {
    add(a);
  }

  const baseClean = name.replace(/[®™©]/g, '').replace(/\s+/g, ' ').trim();
  add(baseClean);

  // Edition-stripped title
  const withoutEdition = baseClean.replace(EDITION_SUFFIX_RE, '').replace(/[:\-–—\s]+$/, '').trim();
  if (withoutEdition.length >= 3 && withoutEdition.toLowerCase() !== baseClean.toLowerCase()) {
    add(withoutEdition);
  }

  // Subtitle splits before ':' or ' - ' / ' – ' / ' — '
  const colonIdx = withoutEdition.indexOf(':');
  if (colonIdx > 0) {
    const prefix = withoutEdition.slice(0, colonIdx).trim();
    const suffix = withoutEdition.slice(colonIdx + 1).trim();
    if (prefix.length >= 3) add(prefix);
    if (suffix.length >= 4 && !/^(?:edition|remastered|classic)$/i.test(suffix)) {
      add(suffix);
    }
  }

  const dashMatch = withoutEdition.match(/^(.+?)\s+[-–—]\s+(.+)$/);
  if (dashMatch) {
    const prefix = dashMatch[1].trim();
    if (prefix.length >= 3) add(prefix);
  }

  // Punctuation-stripped variant (e.g. "Baldur's Gate 3" -> "baldurs gate 3", "Watch_Dogs" -> "watch dogs")
  const noPunct = withoutEdition
    .replace(/['’]/g, '')
    .replace(/[_:/\\-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (noPunct.length >= 3) add(noPunct);

  // Roman <-> Arabic numeral variants on baseClean and withoutEdition
  const candidatesForNumerals = [baseClean, withoutEdition, noPunct];
  for (const cand of candidatesForNumerals) {
    let toArabic = cand;
    for (const [re, rep] of ROMAN_TO_ARABIC) {
      toArabic = toArabic.replace(re, rep);
    }
    if (toArabic !== cand) {
      add(toArabic);
      // Also colon prefix of converted variant
      const cIdx = toArabic.indexOf(':');
      if (cIdx >= 3) add(toArabic.slice(0, cIdx));
    }

    let toRoman = cand;
    for (const [re, rep] of ARABIC_TO_ROMAN) {
      toRoman = toRoman.replace(re, rep);
    }
    if (toRoman !== cand) {
      add(toRoman);
      const cIdx = toRoman.indexOf(':');
      if (cIdx >= 3) add(toRoman.slice(0, cIdx));
    }
  }

  // Remove exact duplicate of original lowercased name if other variants exist, or keep clean list
  return Array.from(result);
}

/**
 * Generates extraRedactTerms from distinctive title words + developer names,
 * merging with existing hand-crafted terms without overwriting them.
 */
export function generateAutoRedactTerms(
  name: string,
  developers: string[] = [],
  existingTerms: string[] = []
): string[] {
  const merged = new Set<string>();
  for (const t of existingTerms) {
    const clean = t.trim().toLowerCase();
    if (clean.length >= 2) merged.add(clean);
  }

  // Add cleaned developer names (both full studio name and distinctive first token if unambiguous)
  for (const dev of developers) {
    const cleanDev = dev
      .replace(/[®™©.,]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleanDev.length < 3) continue;

    const folded = foldText(cleanDev);
    const words = folded.split(/\s+/).filter((w) => w.length >= 2 && !GENERIC_DEV_WORDS.has(w));
    if (words.length >= 1) {
      const stripped = words.join(' ');
      if (stripped.length >= 4) {
        merged.add(stripped);
      }
    }
  }

  // Add cleaned subtitle or distinctive main title stem (without ®/™)
  const cleanName = name.replace(/[®™©]/g, '').replace(EDITION_SUFFIX_RE, '').trim();
  const colonIdx = cleanName.indexOf(':');
  if (colonIdx > 0) {
    const sub = cleanName.slice(colonIdx + 1).trim();
    if (sub.length >= 5 && sub.split(/\s+/).length <= 3) {
      merged.add(sub.toLowerCase());
    }
  }

  return Array.from(merged);
}

export interface DiscoveryCandidate {
  appid: number;
  name: string;
  totalReviews: number;
  inSteamTop100: boolean;
  steamChartRank?: number;
  ccu?: number;
  isCurated?: boolean;
  developer?: string;
}

/**
 * Quality & anti-spam filter for discovered Steam candidates.
 * Real games ONLY; eligible if >= 2,000 total reviews OR currently in Steam Top 100 OR curated.
 */
export function isEligibleDiscoveredGame(cand: DiscoveryCandidate): boolean {
  if (!Number.isInteger(cand.appid) || cand.appid <= 0) return false;
  if (!cand.name || cand.name.trim().length < 2) return false;

  // Curated games always pass (except Wallpaper Engine is already curated)
  if (cand.isCurated) return true;

  if (EXCLUDED_APPIDS.has(cand.appid)) return false;
  if (EXCLUDED_NAME_RE.test(cand.name)) return false;

  // Must meet review volume threshold OR currently be in the Steam Top 100 Most Played chart
  if (cand.inSteamTop100) return true;
  if (cand.totalReviews >= MIN_REVIEWS_ELIGIBLE) return true;

  return false;
}

/**
 * Chooses the games of the Top 1,000 and orders them by how well-known they are in English or in
 * Turkish, whichever is higher: Pro Soccer Online is #40 among Turkish players and nowhere near the
 * worldwide top. Curated games and this week's Steam Top 100 are always in.
 */
export function pickTopGames<
  T extends { appid: number; isCurated?: boolean; inSteamTop100: boolean },
>(
  byScore: T[],
  countsEn: ReadonlyMap<number, number>,
  countsTr: ReadonlyMap<number, number>,
  target: number
): T[] {
  // Without usable counts (Steam not answering) the old popularity score has to do
  const usable = [countsEn, countsTr].filter((c) => c.size >= byScore.length / 2);
  const bestRank = new Map<number, number>();
  for (const counts of usable) {
    [...byScore]
      .sort((a, b) => (counts.get(b.appid) ?? 0) - (counts.get(a.appid) ?? 0))
      .forEach((g, i) =>
        bestRank.set(g.appid, Math.min(bestRank.get(g.appid) ?? Infinity, i + 1))
      );
  }
  const byFamiliarity =
    usable.length === 0
      ? [...byScore]
      : [...byScore].sort((a, b) => bestRank.get(a.appid)! - bestRank.get(b.appid)!);

  const isFixed = (g: T) => Boolean(g.isCurated) || g.inSteamTop100;
  let free = target - byFamiliarity.filter(isFixed).length;
  return byFamiliarity.filter((g) => isFixed(g) || free-- > 0).slice(0, target);
}

function parseJsonArray(json: string | null | undefined): string[] {
  if (!json) return [];
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export interface DiscoveryOptions {
  /** Skip slow 60s SteamSpy request=all page=1 if enough candidates already found */
  fastMode?: boolean;
  onLog?: (msg: string) => void;
}

export interface DiscoveryResult {
  top1000Count: number;
  newlyInserted: number;
  updatedCount: number;
  sourcesSummary: {
    curated: number;
    steamCharts: number;
    steamSpy: number;
    storeSearch: number;
    topReleases: number;
  };
}

/**
 * Runs live Top 1,000 Steam Games discovery from official JSON APIs + SteamSpy,
 * preserves all ~200 curated games with hand-crafted aliases & redact terms,
 * ranks Top 1,000, and updates SQLite `games` table.
 */
export async function runTop1000Discovery(
  db: AppDb,
  opts: DiscoveryOptions = {}
): Promise<DiscoveryResult> {
  const log = opts.onLog ?? ((m: string) => console.log(m));
  const curatedById = new Map<number, CuratedGame>();
  for (const g of CURATED_GAMES) curatedById.set(g.appid, g);

  const pool = new Map<number, DiscoveryCandidate & { score: number }>();

  const mergeCandidate = (
    incoming: DiscoveryCandidate,
    bonusScore: number
  ) => {
    const existing = pool.get(incoming.appid);
    if (!existing) {
      pool.set(incoming.appid, {
        ...incoming,
        score: bonusScore,
      });
    } else {
      if ((!existing.name || existing.name.startsWith('App ')) && incoming.name) {
        existing.name = incoming.name;
      }
      existing.totalReviews = Math.max(existing.totalReviews, incoming.totalReviews);
      existing.inSteamTop100 = existing.inSteamTop100 || incoming.inSteamTop100;
      if (incoming.steamChartRank !== undefined) {
        existing.steamChartRank =
          existing.steamChartRank !== undefined
            ? Math.min(existing.steamChartRank, incoming.steamChartRank)
            : incoming.steamChartRank;
      }
      existing.ccu = Math.max(existing.ccu ?? 0, incoming.ccu ?? 0);
      existing.isCurated = existing.isCurated || incoming.isCurated;
      if (!existing.developer && incoming.developer) existing.developer = incoming.developer;
      existing.score += bonusScore;
    }
  };

  // 1. Curated base (~210 iconic games)
  for (let i = 0; i < CURATED_GAMES.length; i++) {
    const g = CURATED_GAMES[i];
    // Preserve hand-picked Tier 1 priority while letting live Steam popularity refine exact rank
    const tierBonus = i < 50 ? 450 : 220;
    mergeCandidate(
      {
        appid: g.appid,
        name: g.name,
        totalReviews: 10000,
        inSteamTop100: false,
        isCurated: true,
      },
      tierBonus
    );
  }
  log(`[Discovery] Loaded ${CURATED_GAMES.length} curated base games.`);

  // 2. Official Steam Charts (catches day-1 viral launches & daily trending games)
  log('[Discovery] Fetching official Steam Charts (Most Played + Concurrent Players)...');
  const [mostPlayed, concurrent] = await Promise.all([
    fetchSteamChartsMostPlayed(),
    fetchSteamChartsConcurrent(),
  ]);

  const steamChartAppIds = new Set<number>();
  for (const entry of mostPlayed) {
    steamChartAppIds.add(entry.appid);
    const rankBonus = Math.max(50, 600 - entry.rank * 4);
    mergeCandidate(
      {
        appid: entry.appid,
        name: curatedById.get(entry.appid)?.name ?? '',
        totalReviews: 0,
        inSteamTop100: entry.rank <= 100,
        steamChartRank: entry.rank,
        ccu: entry.peakInGame ?? 0,
      },
      rankBonus
    );
  }
  for (const entry of concurrent) {
    steamChartAppIds.add(entry.appid);
    const rankBonus = Math.max(40, 450 - entry.rank * 3);
    mergeCandidate(
      {
        appid: entry.appid,
        name: curatedById.get(entry.appid)?.name ?? '',
        totalReviews: 0,
        inSteamTop100: entry.rank <= 100,
        steamChartRank: entry.rank,
        ccu: entry.concurrentInGame ?? entry.peakInGame ?? 0,
      },
      rankBonus
    );
  }
  log(`[Discovery] Steam Charts returned ${steamChartAppIds.size} unique trending games.`);

  // 3. SteamSpy JSON API (top100in2weeks, top100forever, all page 0 & page 1)
  let steamSpyUnique = 0;
  const spySeen = new Set<number>();
  const ingestSpy = (entries: Awaited<ReturnType<typeof fetchSteamSpyList>>, sourceBonus: number) => {
    for (const item of entries) {
      spySeen.add(item.appid);
      const totalReviews = (item.positive ?? 0) + (item.negative ?? 0);
      const revScore = Math.log10(Math.max(10, totalReviews)) * 75;
      const ccuScore = Math.log10(Math.max(1, item.ccu ?? 0)) * 35;
      mergeCandidate(
        {
          appid: item.appid,
          name: item.name,
          totalReviews,
          inSteamTop100: false,
          ccu: item.ccu ?? 0,
          developer: item.developer,
        },
        sourceBonus + revScore + ccuScore
      );
    }
  };

  log('[Discovery] Fetching SteamSpy top100in2weeks & top100forever...');
  const spy2Weeks = await fetchSteamSpyList('top100in2weeks');
  ingestSpy(spy2Weeks, 200);
  const spyForever = await fetchSteamSpyList('top100forever');
  ingestSpy(spyForever, 260);

  log('[Discovery] Fetching SteamSpy all&page=0...');
  const spyAll0 = await fetchSteamSpyList('all', 0);
  ingestSpy(spyAll0, 60);

  // 3b. Steam's own monthly top releases. SteamSpy has no usable numbers for many recent hits
  // (PEAK, DELTARUNE, Subnautica 2), so without this list they never make it into the pool.
  log('[Discovery] Fetching Steam monthly top releases...');
  const topReleases = await fetchMonthlyTopReleases(TOP_RELEASE_MONTHS);
  for (const appid of topReleases) {
    mergeCandidate({ appid, name: '', totalReviews: 0, inSteamTop100: false }, 0);
  }

  // Games found on earlier days stay candidates. The sources above differ from day to day, and a game
  // should only drop out because others are better known.
  for (const g of db.select({ appid: games.appid, name: games.name }).from(games).all()) {
    mergeCandidate({ appid: g.appid, name: g.name, totalReviews: 0, inSteamTop100: false }, 0);
  }

  // Official name, type and review total for everything found so far
  const applyOfficialData = async (appids: number[]) => {
    for (const [appid, item] of await fetchStoreItems(appids)) {
      const cand = pool.get(appid);
      if (!cand) continue;
      if (!cand.isCurated && (!item.isGame || item.isAdultOnly || item.totalReviews === 0)) {
        pool.delete(appid);
        continue;
      }
      if (!cand.name) cand.name = item.name;
      cand.totalReviews = item.totalReviews;
      // SteamSpy entries already carry a popularity score; give the others the same scale
      if (!spySeen.has(appid)) {
        cand.score += 60 + Math.log10(Math.max(10, item.totalReviews)) * 75;
      }
    }
  };
  const officialChecked = new Set(pool.keys());
  await applyOfficialData(Array.from(officialChecked));
  log(`[Discovery] Steam top releases listed ${topReleases.length} apps.`);

  // Respect 1 req/60s for SteamSpy request=all&page=1 (only if needed or not in fastMode)
  const eligibleSoFar = Array.from(pool.values()).filter(isEligibleDiscoveredGame).length;
  log(`[Discovery] Eligible games after SteamSpy page=0: ${eligibleSoFar}`);

  if (!opts.fastMode && eligibleSoFar < TOP_1000_TARGET + 150) {
    log('[Discovery] Waiting 60s rate limit before SteamSpy all&page=1...');
    const spyAll1 = await fetchSteamSpyList('all', 1);
    ingestSpy(spyAll1, 45);
  }
  steamSpyUnique = spySeen.size;
  log(`[Discovery] SteamSpy contributed ${steamSpyUnique} unique apps.`);

  // 4. Supplement with official Steam Store JSON search if below 1,000 eligible OR to enrich top sellers
  let storeSearchCount = 0;
  const countEligible = () => Array.from(pool.values()).filter(isEligibleDiscoveredGame).length;

  // Always fetch top 100 topsellers from Steam Store JSON search (2 calls @ 1 req/s) for fresh releases
  log('[Discovery] Fetching Steam Store JSON topsellers & top-reviewed supplements...');
  for (let start = 0; start < 100; start += 50) {
    const items = await fetchSteamStoreSearchJson('topsellers', start, 50);
    for (let idx = 0; idx < items.length; idx++) {
      storeSearchCount++;
      mergeCandidate(
        {
          appid: items[idx].appid,
          name: items[idx].name,
          // Placeholder until the official total is applied below
          totalReviews: officialChecked.has(items[idx].appid) ? 0 : MIN_REVIEWS_ELIGIBLE,
          inSteamTop100: false,
        },
        140 - Math.floor((start + idx) * 0.8)
      );
    }
  }

  // Supplement with Reviews_DESC pages until we comfortably exceed 1,000 eligible games
  for (let start = 0; start < 1400 && countEligible() < TOP_1000_TARGET + 80; start += 50) {
    const items = await fetchSteamStoreSearchJson('reviews', start, 50);
    if (items.length === 0) break;
    for (let idx = 0; idx < items.length; idx++) {
      storeSearchCount++;
      const rankPos = start + idx;
      mergeCandidate(
        {
          appid: items[idx].appid,
          name: items[idx].name,
          // Reviews_DESC top ~1,400 Steam games all have >= 2,000+ reviews
          totalReviews: officialChecked.has(items[idx].appid)
            ? 0
            : Math.max(MIN_REVIEWS_ELIGIBLE, 50000 - rankPos * 30),
          inSteamTop100: false,
        },
        Math.max(20, 180 - Math.floor(rankPos * 0.12))
      );
    }
  }
  log(`[Discovery] Store JSON search scanned ${storeSearchCount} entries.`);

  await applyOfficialData(Array.from(pool.keys()).filter((appid) => !officialChecked.has(appid)));

  // Filter eligible candidates & sort by composite score (higher = more iconic/popular)
  const eligible = Array.from(pool.values()).filter(isEligibleDiscoveredGame);
  eligible.sort((a, b) => {
    // Boost strong popularity score + chart presence + total reviews
    const scoreA =
      a.score +
      (a.inSteamTop100 ? 300 : 0) +
      Math.log10(Math.max(10, a.totalReviews)) * 40;
    const scoreB =
      b.score +
      (b.inSteamTop100 ? 300 : 0) +
      Math.log10(Math.max(10, b.totalReviews)) * 40;
    return scoreB - scoreA || a.appid - b.appid;
  });

  // Who makes the list, and in which order, depends on how many players wrote about a game
  log('[Discovery] Counting English and Turkish reviews...');
  const eligibleIds = eligible.map((c) => c.appid);
  const countsEn = await fetchReviewCounts(eligibleIds, 'english');
  const countsTr = await fetchReviewCounts(eligibleIds, 'turkish');
  const top1000 = pickTopGames(eligible, countsEn, countsTr, TOP_1000_TARGET);

  // Persist Top 1,000 into SQLite `games` table
  const nowIso = new Date().toISOString();
  const nowMs = Date.now();
  let newlyInserted = 0;
  let updatedCount = 0;

  for (let i = 0; i < top1000.length; i++) {
    const item = top1000[i];
    const rank = i + 1;
    const curated = curatedById.get(item.appid);
    const existing = db.select().from(games).where(eq(games.appid, item.appid)).get();

    const existingAliases = existing ? parseJsonArray(existing.aliasesJson) : [];
    const baseAliases = Array.from(new Set([...(curated?.aliases ?? []), ...existingAliases]));
    const smartAliases = generateSmartAliases(curated?.name ?? item.name, baseAliases);

    const existingRedact = existing ? parseJsonArray(existing.extraRedactTermsJson) : [];
    const baseRedact = Array.from(
      new Set([...(curated?.extraRedactTerms ?? []), ...existingRedact])
    );
    const smartRedact = generateAutoRedactTerms(
      curated?.name ?? item.name,
      item.developer ? [item.developer] : [],
      baseRedact
    );

    const defaultHeader = `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${item.appid}/header.jpg`;

    if (!existing) {
      db.insert(games)
        .values({
          appid: item.appid,
          name: curated?.name ?? item.name,
          aliasesJson: JSON.stringify(smartAliases),
          extraRedactTermsJson: JSON.stringify(smartRedact),
          releaseYear: curated?.fallbackYear ?? null,
          genresJson: JSON.stringify(curated?.fallbackGenres ?? []),
          headerImage: defaultHeader,
          popularityRank: rank,
          reviewsTotalEn: countsEn.get(item.appid) ?? null,
          reviewsTotalTr: countsTr.get(item.appid) ?? null,
          inTop1000: 1,
          updatedAt: nowIso,
        })
        .run();
      newlyInserted++;
    } else {
      db.update(games)
        .set({
          name: curated?.name ?? existing.name,
          aliasesJson: JSON.stringify(smartAliases),
          extraRedactTermsJson: JSON.stringify(smartRedact),
          popularityRank: rank,
          reviewsTotalEn: countsEn.get(item.appid) ?? existing.reviewsTotalEn,
          reviewsTotalTr: countsTr.get(item.appid) ?? existing.reviewsTotalTr,
          inTop1000: 1,
          updatedAt: nowIso,
        })
        .where(eq(games.appid, item.appid))
        .run();
      updatedCount++;
    }
  }

  // Mark any games that dropped out of Top 1,000
  const topIds = top1000.map((g) => g.appid);
  if (topIds.length > 0) {
    db.update(games)
      .set({ inTop1000: 0, popularityRank: null })
      .where(notInArray(games.appid, topIds))
      .run();
  }

  db.insert(syncMeta)
    .values({
      key: 'last_discovery_at',
      value: nowIso,
      updatedAt: nowMs,
    })
    .onConflictDoUpdate({
      target: syncMeta.key,
      set: { value: nowIso, updatedAt: nowMs },
    })
    .run();

  log(
    `[Discovery] Complete: ${top1000.length} games ranked in Top 1,000 (+${newlyInserted} new, ${updatedCount} updated).`
  );

  return {
    top1000Count: top1000.length,
    newlyInserted,
    updatedCount,
    sourcesSummary: {
      curated: CURATED_GAMES.length,
      steamCharts: steamChartAppIds.size,
      steamSpy: steamSpyUnique,
      storeSearch: storeSearchCount,
      topReleases: topReleases.length,
    },
  };
}
