import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { eq } from 'drizzle-orm';
import { createDatabase } from '../db/index.js';
import {
  REVIEW_ACTIVE,
  REVIEW_GENERIC,
  REVIEW_UNFIT,
  dailyChallenges,
  games,
  reviews,
} from '../db/schema.js';
import { evaluateReview, type SupportedLang } from '../lib/reviewFilter.js';
import { redactReviewText } from '../lib/redactor.js';
import { isSpoiler, isWrongLanguage } from '../lib/reviewSignals.js';
import { fetchSteamReviewsPage } from '../lib/steamClient.js';
import { RESEED_IF_SEEDED_BEFORE, runResumableBackfill } from '../services/dailySyncService.js';
import { endlessMaxRank, getFamiliarityRanks } from '../services/familiarity.js';
import { curateReviews } from '../services/curatorService.js';
import { GameService, bestReviews, isSameGame, pickClueReview } from '../services/gameService.js';
import { UpstashLeaderboardStore } from '../services/leaderboardStore.js';
import { decryptRoundToken } from '../lib/roundToken.js';

const LIFE_IS_STRANGE =
  'RESTORANDA ZAMANI GERİYE ALIRSANIZ MÜZİK OLDUĞU GİBİ ÇALMAYA DEVAM EDİYOR ADAMI SİKERLER BÖYLE';

const reasonOf = (text: string, language: SupportedLang) =>
  evaluateReview({ text, language, votesUp: 0, votesFunny: 0 }).reason;

const visible = (text: string, name: string, aliases: string[] = []) =>
  redactReviewText(text, { name, aliases, extraRedactTerms: [] })
    .map((s) => (s.type === 'text' ? s.value : '█'))
    .join('');

describe('Review language', () => {
  it('rejects English text filed as Turkish and the other way round', () => {
    expect(
      reasonOf('The game still lacks Turkish language support and that is a shame for the players.', 'tr')
    ).toBe('wrong_language');
    expect(reasonOf('Muy buen juego, los gráficos son una maravilla pero el final es muy corto.', 'en')).toBe(
      'wrong_language'
    );
    expect(isWrongLanguage('Bu oyun çok güzel ama biraz pahalı, indirimde alın.', 'en')).toBe(true);
  });

  it('keeps real Turkish, also without Turkish letters or with English gaming slang', () => {
    for (const t of [
      LIFE_IS_STRANGE,
      'cok guzel oyun ama arkadas olmadan cekilmez, build yapip boss kesmek cok zevkli',
      'mnakoduğumun yamyamı, bir oturuşta 10 kilo et yiyor. sonra gelip kampı basıyor',
    ]) {
      expect(reasonOf(t, 'tr')).toBeUndefined();
    }
  });
});

describe('Spoilers', () => {
  it('rejects plot spoilers and anything the author hid behind a spoiler tag', () => {
    expect(
      isSpoiler('Mafia 2 oynadığımda tommy nin ölüm sahnesini gördüğümde bu adam kim demiştim')
    ).toBe(true);
    expect(reasonOf('Hikayesi çok iyi ama [spoiler]babası aslında yaşıyor[/spoiler] ona çok şaşırdım.', 'tr')).toBe(
      'spoiler'
    );
    expect(isSpoiler('I cried so much when Arthur dies, what a story.')).toBe(true);
  });

  it('does not mistake dying in the game or "no spoilers" for a spoiler', () => {
    expect(isSpoiler('No spoilers but the ending is worth it, go in blind.')).toBe(false);
    expect(isSpoiler('spoiler vermeden söyleyeyim, atmosferi çok iyi')).toBe(false);
    expect(isSpoiler('Güzel ama öldükten sonra ruhunuzu almadan bir daha ölmeniz can sıkıcı')).toBe(false);
    expect(isSpoiler(LIFE_IS_STRANGE)).toBe(false);
  });
});

describe('Title leaks', () => {
  it('hides series names, entry names and sequel numbers', () => {
    expect(visible('i suggest that you play kcd1 before kcd2', 'Kingdom Come: Deliverance', ['kcd'])).toBe(
      'i suggest that you play █ before █'
    );
    expect(visible('best resident evil so far', 'Resident Evil 4')).toBe('best █ so far');
    expect(visible("playing no man's sky since launch", "No Man's Sky")).toBe('playing █ since launch');
    expect(visible('my first Monster Hunter game', 'Monster Hunter Wilds')).toBe('my first █ game');
    expect(visible('klasik portal oyunu', 'Portal 2')).toBe('klasik █ oyunu');
    expect(visible('Mafia 2 daha iyiydi', 'Mafia: Definitive Edition')).toBe('█ daha iyiydi');
    expect(visible('173 saat seks mi terrariamı deseler', 'Terraria')).not.toMatch(/terraria/i);
  });

  it('hides one-word names that were split or lost their plural', () => {
    expect(visible('YKS çalışmak yerine Aim Lab çalışın', 'Aimlabs')).toBe('YKS çalışmak yerine █ çalışın');
    expect(visible("aim-labs'te saatlerim geçti", 'Aimlabs')).toBe('█ saatlerim geçti');
    expect(visible('under tale oynayın', 'Undertale')).toBe('█ oynayın');
    expect(visible('my aim is bad in this lab', 'Aimlabs')).toBe('my aim is bad in this lab');
  });

  it('leaves playtimes and other games alone', () => {
    expect(visible('Skyrim 5 saat sürdü', 'The Elder Scrolls V: Skyrim Special Edition', ['skyrim'])).toBe(
      '█ 5 saat sürdü'
    );
    expect(visible('reminds me of resident evil', 'Dead Space')).toBe('reminds me of resident evil');
  });
});

describe('curateReviews', () => {
  function seed() {
    const ctx = createDatabase(':memory:');
    const now = new Date().toISOString();
    for (let g = 1; g <= 40; g++) {
      ctx.db
        .insert(games)
        .values({
          appid: g,
          name: `Oyunadı${String.fromCharCode(96 + (g % 26) + 1)}${g}`,
          inTop1000: 1,
          popularityRank: g,
          updatedAt: now,
        })
        .run();
    }
    let n = 0;
    const add = (appid: number, rawText: string, votesFunny = 0) =>
      ctx.db
        .insert(reviews)
        .values({
          steamReviewId: `r${++n}`,
          appid,
          language: 'tr',
          rawText,
          redactedSegmentsJson: JSON.stringify([{ type: 'text', value: rawText }]),
          normalizedText: rawText,
          votedUp: 1,
          playtimeHours: 4,
          timestampCreated: 1,
          votesUp: 0,
          votesFunny,
          qualityScore: 1,
          sourceBucket: 'all',
          createdAt: now,
        })
        .returning({ id: reviews.id })
        .get().id;
    // Enough bland reviews everywhere for the corpus to know what "generic" looks like
    for (let i = 0; i < 400; i++) {
      add((i % 40) + 1, 'çok güzel bir oyun herkese kesinlikle tavsiye ederim alın oynayın pişman olmazsınız');
    }
    return { ctx, add };
  }
  const flagOf = (ctx: ReturnType<typeof createDatabase>, id: number) =>
    ctx.db.select().from(reviews).where(eq(reviews.id, id)).get()!.isDisabled;

  it('keeps funny and specific reviews, hides bland, foreign and spoiling ones, and is repeatable', () => {
    const { ctx, add } = seed();
    const funny = add(7, LIFE_IS_STRANGE, 1);
    const specificA = add(8, 'kömür madeni çöktü, işçiler dondu, jeneratör patladı, halk beni sürgüne yolladı');
    const specificB = add(8, 'jeneratör kömür yetiştiremiyor, işçiler isyanda, halk sürgüne göndermek istiyor');
    const bland = add(9, 'kesinlikle güzel bir oyun herkese tavsiye ederim alın pişman olmazsınız');
    const english = add(9, 'The updates are bad and you will hate what they did to this game, trust me.');
    const spoiler = add(9, 'Finale gelince tommy nin ölüm sahnesini gördüm ve çok ağladım gerçekten.');

    curateReviews(ctx.db, { onLog: () => {} });
    expect(flagOf(ctx, funny)).toBe(REVIEW_ACTIVE);
    expect(flagOf(ctx, specificA)).toBe(REVIEW_ACTIVE);
    expect(flagOf(ctx, specificB)).toBe(REVIEW_ACTIVE);
    expect(flagOf(ctx, bland)).toBe(REVIEW_GENERIC);
    expect(flagOf(ctx, english)).toBe(REVIEW_UNFIT);
    expect(flagOf(ctx, spoiler)).toBe(REVIEW_UNFIT);

    const before = ctx.db.select().from(reviews).all();
    curateReviews(ctx.db, { onLog: () => {} });
    expect(ctx.db.select().from(reviews).all()).toEqual(before);
  });

  it("resets upcoming dailies that use a hidden review but never today's", () => {
    const { ctx, add } = seed();
    const english = add(9, 'The updates are bad and you will hate what they did to this game, trust me.');
    for (const challengeDate of ['2026-12-18', '2026-12-19']) {
      ctx.db
        .insert(dailyChallenges)
        .values({ challengeDate, challengeNumber: 1, language: 'tr', roundIndex: 0, appid: 9, reviewId: english })
        .run();
    }
    const res = curateReviews(ctx.db, { todayUtc: '2026-12-18', onLog: () => {} });
    expect(res.dailiesReset).toBe(1);
    expect(ctx.db.select().from(dailyChallenges).all().map((d) => d.challengeDate)).toEqual(['2026-12-18']);
  });
});

describe('Round selection', () => {
  it('opens up less known games as the Endless streak grows', () => {
    expect([0, 3, 7, 12, 20].map(endlessMaxRank)).toEqual([150, 300, 500, 750, Infinity]);
  });

  it('ranks games by how well players of that language know them', () => {
    const { db } = createDatabase(':memory:');
    const add = (appid: number, popularityRank: number, en: number | null, tr: number | null) =>
      db
        .insert(games)
        .values({
          appid,
          name: `Game ${appid}`,
          inTop1000: 1,
          popularityRank,
          reviewsTotalEn: en,
          reviewsTotalTr: tr,
          updatedAt: 'x',
        })
        .run();
    add(1, 1, 9000, 10);
    add(2, 2, 5000, 400);
    add(3, 998, 7000, 32000);
    const order = (lang: SupportedLang) =>
      [...getFamiliarityRanks(db, lang)].sort((a, b) => a[1] - b[1]).map(([appid]) => appid);
    expect(order('tr')).toEqual([3, 2, 1]);
    expect(order('en')).toEqual([1, 3, 2]);

    // Snapshot without counts: overall popularity has to do
    db.update(games).set({ reviewsTotalTr: null }).run();
    expect(order('tr')).toEqual([1, 2, 3]);
  });

  it('draws from the better part of the reviews but keeps some variety', () => {
    expect(bestReviews([1, 2], 10)).toEqual([1, 2]);
    expect(bestReviews([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 10)).toHaveLength(6);
    expect(bestReviews(Array.from({ length: 28 }, (_, i) => i), 10)).toHaveLength(10);
  });

  it('prefers a clue 4 review about something else than the main review', () => {
    const row = (id: number, rawText: string, qualityScore: number) => ({ id, rawText, qualityScore }) as any;
    const main = row(1, 'Türkçe dil desteği yok, Türkçe dil desteği gelsin artık', 5);
    const same = row(2, 'Türkçe dil desteği gelsin', 6);
    const other = row(3, 'Atları besleyip kervanla köy köy dolaşmak', 4);
    expect(pickClueReview(main, [main, same, other], 'tr')?.id).toBe(3);
    expect(pickClueReview(main, [main], 'tr')).toBeNull();
  });
});

describe('Steam review fetching', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('asks for all-time reviews including free games, and for a day range only when given', async () => {
    const sent: any[] = [];
    vi.stubGlobal('fetch', async (url: string) => {
      sent.push(JSON.parse(new URL(url).searchParams.get('input_json')!));
      return new Response(JSON.stringify({ response: { reviews: [], cursor: '*' } }));
    });
    await fetchSteamReviewsPage({ appid: 1, language: 'turkish' });
    await fetchSteamReviewsPage({ appid: 1, language: 'turkish', dayRange: 14 });
    expect(sent[0]).toMatchObject({ day_range: 0, purchase_type: 1 });
    expect(sent[1]).toMatchObject({ day_range: 14, purchase_type: 1 });
  });

  it('fetches games seeded by the old code again, even after the database was reopened', async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rg-reseed-')), 'db.sqlite');
    const before = createDatabase(file);
    const old = RESEED_IF_SEEDED_BEFORE - 60_000;
    const row = (appid: number, at: number) => ({
      appid,
      name: `Game ${appid}`,
      inTop1000: 1,
      popularityRank: appid,
      lastSeededAt: at,
      seededAt: new Date(at).toISOString(),
      updatedAt: 'x',
    });
    before.db
      .insert(games)
      .values([row(1, old), row(2, old), row(3, RESEED_IF_SEEDED_BEFORE + 60_000)])
      .run();
    vi.stubGlobal('fetch', async (url: string) =>
      new Response(
        JSON.stringify(
          url.includes('appdetails')
            ? { [new URL(url).searchParams.get('appids')!]: { success: true, data: { type: 'game', name: 'x' } } }
            : { response: {} }
        )
      )
    );
    const run = (db: typeof before.db) => runResumableBackfill(db, { limit: 1, onLog: () => {} });

    expect((await run(before.db)).processed).toBe(1);
    before.sqlite.close();
    const after = createDatabase(file);
    expect((await run(after.db)).processed).toBe(1);
    expect((await run(after.db)).processed).toBe(0);
    after.sqlite.close();
  });
});

describe('Endless memory', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('does not repeat games after a server restart wiped the disk', async () => {
    // Just enough of Upstash's REST API: the only thing that survives the restart
    const redis = new Map<string, string>();
    const run = (cmd: string[]) => {
      if (cmd[0] === 'GET') return redis.get(cmd[1]) ?? null;
      if (cmd[0] === 'SET') redis.set(cmd[1], cmd[2]);
      return cmd[0] === 'SMEMBERS' ? [] : 1;
    };
    vi.stubGlobal('fetch', async (url: string, init?: { body?: string }) => {
      if (!url.startsWith('https://redis.test')) return new Response('{}');
      const body = JSON.parse(init!.body!);
      return new Response(
        JSON.stringify(
          Array.isArray(body[0]) ? body.map((c: string[]) => ({ result: run(c) })) : { result: run(body) }
        )
      );
    });

    const bootServer = () => {
      const { db } = createDatabase(':memory:');
      for (let appid = 1; appid <= 40; appid++) {
        db.insert(games)
          .values({ appid, name: `Game ${appid}`, inTop1000: 1, popularityRank: appid, updatedAt: 'x' })
          .run();
        db.insert(reviews)
          .values({
            steamReviewId: `r${appid}`,
            appid,
            language: 'tr',
            rawText: `yorum ${appid}`,
            redactedSegmentsJson: '[]',
            normalizedText: `yorum ${appid}`,
            votedUp: 1,
            timestampCreated: 1,
            createdAt: 'x',
          })
          .run();
      }
      return new GameService(db, new UpstashLeaderboardStore('https://redis.test', 'token'));
    };

    const dealt: number[] = [];
    for (let restart = 0; restart < 3; restart++) {
      const server = bootServer();
      for (let i = 0; i < 10; i++) {
        const round = await server.getNextEndlessRound('tr', 'returning-player-1');
        const { appid } = decryptRoundToken(round!.roundToken)!;
        dealt.push(appid);
        await server.submitGuess({ roundToken: round!.roundToken, guessedAppId: appid, attemptNumber: 1 });
      }
    }
    expect(new Set(dealt).size).toBe(30);
  });
});

describe('Editions of the same game', () => {
  it('accepts the other edition but not a sequel', () => {
    expect(isSameGame('The Elder Scrolls V: Skyrim', 'The Elder Scrolls V: Skyrim Special Edition')).toBe(true);
    expect(isSameGame('Grand Theft Auto V', 'Grand Theft Auto V Enhanced')).toBe(true);
    expect(isSameGame('OneShot', 'OneShot')).toBe(true);
    expect(isSameGame('Portal', 'Portal 2')).toBe(false);
    expect(isSameGame('Counter-Strike', 'Counter-Strike: Source')).toBe(false);
  });
});
