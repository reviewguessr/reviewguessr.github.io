import { describe, it, expect } from 'vitest';
import { encryptRoundToken, decryptRoundToken } from '../lib/roundToken.js';
import { CURATED_GAMES } from '../data/curatedGames.js';
import { searchGames } from '../lib/fuzzySearch.js';

describe('Opaque Round Token & Curated Games Search', () => {
  it('encrypts and authenticates round tokens without leaking appid', () => {
    const token = encryptRoundToken(
      {
        mode: 'daily',
        lang: 'en',
        appid: 1174180,
        reviewId: 42,
        clueReviewId: 99,
        challengeDate: '2026-12-18',
        roundIndex: 0,
        iat: Date.now(),
      },
      'test-secret-key'
    );

    expect(token).not.toContain('1174180');
    expect(Buffer.from(token, 'base64url').toString('utf8')).not.toContain('1174180');

    const decoded = decryptRoundToken(token, 'test-secret-key');
    expect(decoded).not.toBeNull();
    expect(decoded?.appid).toBe(1174180);
    expect(decoded?.reviewId).toBe(42);

    // Tampering fails authentication
    const tampered = token.slice(0, -2) + (token.endsWith('AA') ? 'BB' : 'AA');
    expect(decryptRoundToken(tampered, 'test-secret-key')).toBeNull();
  });

  it('contains 200+ unique curated Steam games with zero duplicate appids', () => {
    const appIds = new Set(CURATED_GAMES.map((g) => g.appid));
    expect(CURATED_GAMES.length).toBeGreaterThanOrEqual(200);
    expect(appIds.size).toBe(CURATED_GAMES.length);
  });

  it('fuzzy searches common aliases accurately', () => {
    const searchable = CURATED_GAMES.map((g) => ({
      appid: g.appid,
      name: g.name,
      aliases: g.aliases,
      releaseYear: g.fallbackYear ?? null,
    }));

    expect(searchGames(searchable, 'gta 5')[0]?.appid).toBe(271590);
    expect(searchGames(searchable, 'rdr2')[0]?.appid).toBe(1174180);
    expect(searchGames(searchable, 'cs2')[0]?.appid).toBe(730);
    expect(searchGames(searchable, 'bg3')[0]?.appid).toBe(1086940);
    expect(searchGames(searchable, 'ets2')[0]?.appid).toBe(227300);
    expect(searchGames(searchable, 'skyrim')[0]?.appid).toBe(489830);
  });
});
