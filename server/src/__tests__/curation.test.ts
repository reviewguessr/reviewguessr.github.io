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
import { queueReseedIfOutdated } from '../services/dailySyncService.js';
import { curateReviews } from '../services/curatorService.js';
import { bestReviews, endlessMaxRank, isSameGame, pickClueReview } from '../services/gameService.js';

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
    expect([0, 3, 7, 12].map(endlessMaxRank)).toEqual([150, 300, 500, Infinity]);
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

  it('queues already seeded games for one fresh all-time fetch', () => {
    const { db } = createDatabase(':memory:');
    db.insert(games)
      .values({ appid: 1, name: 'A', inTop1000: 1, lastSeededAt: 5, updatedAt: 'x' })
      .run();
    expect(queueReseedIfOutdated(db)).toBe(1);
    expect(db.select().from(games).get()!.lastSeededAt).toBeNull();
    db.update(games).set({ lastSeededAt: 9 }).run();
    expect(queueReseedIfOutdated(db)).toBe(0);
    expect(db.select().from(games).get()!.lastSeededAt).toBe(9);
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
