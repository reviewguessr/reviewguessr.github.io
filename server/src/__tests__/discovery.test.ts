import { describe, it, expect } from 'vitest';
import {
  generateSmartAliases,
  generateAutoRedactTerms,
  isEligibleDiscoveredGame,
  pickTopGames,
} from '../services/discoveryService.js';

describe('Top 1,000 Discovery Filtering & Smart Alias/Redact Generation', () => {
  it('generates Roman <-> Arabic variants, strips ®/™, splits subtitles, and preserves hand-crafted aliases', () => {
    const aliases = generateSmartAliases('DARK SOULS™ III: Deluxe Edition', ['ds3', 'dark souls 3']);
    expect(aliases).toContain('ds3');
    expect(aliases).toContain('dark souls 3');
    expect(aliases).toContain('dark souls iii');

    const gtaAliases = generateSmartAliases('Grand Theft Auto® V', ['gta 5', 'gtav']);
    expect(gtaAliases).toContain('gta 5');
    expect(gtaAliases).toContain('gtav');
    expect(gtaAliases).toContain('grand theft auto 5');
    expect(gtaAliases).toContain('grand theft auto v');

    const civAliases = generateSmartAliases("Sid Meier's Civilization® VI", []);
    expect(civAliases).toContain("sid meier's civilization 6");
    expect(civAliases).toContain('sid meiers civilization 6');

    const subtitleSplit = generateSmartAliases('Hollow Knight: Silksong', []);
    expect(subtitleSplit).toContain('hollow knight');
    expect(subtitleSplit).toContain('silksong');

    const dashSplit = generateSmartAliases('Disco Elysium - The Final Cut', []);
    expect(dashSplit).toContain('disco elysium');
  });

  it('auto-generates extraRedactTerms from developer names without overwriting hand-crafted terms', () => {
    const terms = generateAutoRedactTerms(
      'ELDEN RING: Shadow of the Erdtree',
      ['FromSoftware Inc.'],
      ['malenia', 'tarnished']
    );
    expect(terms).toContain('malenia');
    expect(terms).toContain('tarnished');
    expect(terms).toContain('fromsoftware');
  });

  it('filters real games cleanly: accepts >=2000 reviews or Steam Top 100, rejects DLC/tools/adult shovelware', () => {
    expect(
      isEligibleDiscoveredGame({
        appid: 1245620,
        name: 'ELDEN RING',
        totalReviews: 700000,
        inSteamTop100: true,
      })
    ).toBe(true);

    // Day-1 viral launch in Steam Top 100 with <2000 reviews MUST be accepted
    expect(
      isEligibleDiscoveredGame({
        appid: 9999999,
        name: 'Brand New Viral Launch',
        totalReviews: 450,
        inSteamTop100: true,
      })
    ).toBe(true);

    // Low-review game outside Top 100 MUST be rejected
    expect(
      isEligibleDiscoveredGame({
        appid: 8888888,
        name: 'Obscure Indie Prototype',
        totalReviews: 620,
        inSteamTop100: false,
      })
    ).toBe(false);

    // Soundtracks, demos, DLCs, tools, dedicated servers, adult shovelware MUST be rejected
    expect(
      isEligibleDiscoveredGame({
        appid: 5555551,
        name: 'Portal 2 - Original Soundtrack',
        totalReviews: 12000,
        inSteamTop100: false,
      })
    ).toBe(false);

    expect(
      isEligibleDiscoveredGame({
        appid: 5555552,
        name: 'Valheim Dedicated Server',
        totalReviews: 5000,
        inSteamTop100: true,
      })
    ).toBe(false);

    expect(
      isEligibleDiscoveredGame({
        appid: 5555553,
        name: 'Hentai Waifu Uncovered 18+',
        totalReviews: 8000,
        inSteamTop100: false,
      })
    ).toBe(false);

    expect(
      isEligibleDiscoveredGame({
        appid: 250820, // SteamVR tool
        name: 'SteamVR',
        totalReviews: 90000,
        inSteamTop100: true,
      })
    ).toBe(false);
  });

  it('picks games known in either language, keeps curated and chart games, and finds "Schedule 1"', () => {
    const game = (appid: number, extra = {}) => ({ appid, inSteamTop100: false, ...extra });
    // Best popularity score first
    const byScore = [game(1), game(2), game(3), game(4, { isCurated: true }), game(5), game(6, { inSteamTop100: true })];
    const en = new Map([[1, 900], [2, 800], [3, 10], [4, 5], [5, 20], [6, 1]]);
    const tr = new Map([[1, 50], [2, 40], [3, 1], [4, 2], [5, 700], [6, 0]]);
    const ids = (games: Array<{ appid: number }>) => games.map((g) => g.appid);

    // 5 is unknown worldwide but #1 in Turkish; 3 is known nowhere and has to go
    expect(ids(pickTopGames(byScore, en, tr, 5))).toEqual([1, 5, 2, 4, 6]);
    // Steam gave no counts: order by score, fixed games still in
    expect(ids(pickTopGames(byScore, new Map(), new Map(), 4))).toEqual([1, 2, 4, 6]);

    expect(generateSmartAliases('Schedule I')).toContain('schedule 1');
  });
});
