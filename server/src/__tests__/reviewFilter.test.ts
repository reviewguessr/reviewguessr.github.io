import { describe, it, expect } from 'vitest';
import { evaluateReview } from '../lib/reviewFilter.js';

describe('Review Filter', () => {
  it('accepts clean English and Turkish reviews within 45..320 chars', () => {
    const en = evaluateReview({
      text: 'Bought this on sale thinking I would play for an hour. Looked up and the sun was rising. Still cannot beat the second boss.',
      language: 'en',
      votesUp: 420,
      votesFunny: 85,
    });
    expect(en.accepted).toBe(true);
    expect(en.qualityScore).toBeGreaterThan(10);

    const tr = evaluateReview({
      text: 'Arkadaşlarla bir akşam girelim dedik, sabah ezanını dinleyerek çıktık. Atmosferi ve ses tasarımı tek kelimeyle olağanüstü.',
      language: 'tr',
      votesUp: 150,
      votesFunny: 40,
    });
    expect(tr.accepted).toBe(true);
    expect(tr.qualityScore).toBeGreaterThan(8);
  });

  it('rejects reviews shorter than 45 chars or longer than 320 chars', () => {
    expect(
      evaluateReview({ text: 'Best game ever 10/10 would recommend!', language: 'en', votesUp: 100, votesFunny: 0 }).accepted
    ).toBe(false);

    expect(
      evaluateReview({ text: 'A valid sentence repeated many times. '.repeat(12), language: 'en', votesUp: 100, votesFunny: 0 }).accepted
    ).toBe(false);
  });

  it('rejects copy-paste checklist and scorecard templates', () => {
    const checklist = evaluateReview({
      text: '---{ Graphics }--- ☐ You forget what reality is ☑ Beautiful ☐ Good ☐ Decent',
      language: 'en',
      votesUp: 500,
      votesFunny: 10,
    });
    expect(checklist.accepted).toBe(false);

    const trScorecard = evaluateReview({
      text: 'Grafikler: 10/10 Hikaye: 9/10 Oynanış: 10/10 Fiyat: 8/10 kesinlikle alınır.',
      language: 'tr',
      votesUp: 200,
      votesFunny: 5,
    });
    expect(trScorecard.accepted).toBe(false);
  });

  it('rejects ASCII art, Braille, and box-drawing art', () => {
    const braille = evaluateReview({
      text: '⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿ This game is pretty good I guess ⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿⣿',
      language: 'en',
      votesUp: 1000,
      votesFunny: 500,
    });
    expect(braille.accepted).toBe(false);

    const boxArt = evaluateReview({
      text: '╔════════════╗\n║ GREAT GAME ║\n╚════════════╝ Really enjoyed playing it with friends!',
      language: 'en',
      votesUp: 100,
      votesFunny: 0,
    });
    expect(boxArt.accepted).toBe(false);
  });

  it('ranks higher votes_up and votes_funny reviews above low-vote reviews', () => {
    const text = 'The combat feels heavy and deliberate, and every victory after twenty attempts feels genuinely earned.';
    const high = evaluateReview({ text, language: 'en', votesUp: 1200, votesFunny: 300 });
    const low = evaluateReview({ text, language: 'en', votesUp: 2, votesFunny: 0 });
    expect(high.accepted).toBe(true);
    expect(low.accepted).toBe(true);
    expect(high.qualityScore).toBeGreaterThan(low.qualityScore);
  });
});
