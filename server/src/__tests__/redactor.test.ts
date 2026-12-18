import { describe, it, expect } from 'vitest';
import { redactReviewText, getRedactionRatio } from '../lib/redactor.js';

describe('Smart Redactor', () => {
  it('redacts English game title, aliases, and extra terms without leaking original text', () => {
    const segments = redactReviewText(
      "I spent 400 hours in Skyrim modding Whiterun until Todd Howard broke my save.",
      {
        name: 'The Elder Scrolls V: Skyrim Special Edition',
        aliases: ['skyrim', 'tes 5'],
        extraRedactTerms: ['bethesda', 'todd howard', 'whiterun', 'dovahkiin'],
      }
    );

    const serialized = JSON.stringify(segments).toLowerCase();
    expect(serialized).not.toContain('skyrim');
    expect(serialized).not.toContain('whiterun');
    expect(serialized).not.toContain('todd');
    expect(serialized).not.toContain('howard');

    const redactedBlocks = segments.filter((s) => s.type === 'redacted');
    expect(redactedBlocks.length).toBe(3);
    expect(segments.some((s) => s.type === 'text' && s.value.includes('400 hours'))).toBe(true);
  });

  it('handles Turkish agglutinative suffixes with and without apostrophes', () => {
    const text =
      "Skyrim'de saatlerimi harcadım, Skyrimde buglar bitmiyor ama Whiterun'dan ayrılmak zor. Geralt'ın hikayesi burada yok.";
    const segments = redactReviewText(text, {
      name: 'The Elder Scrolls V: Skyrim Special Edition',
      aliases: ['skyrim'],
      extraRedactTerms: ['whiterun', 'bethesda'],
    });

    const visibleText = segments
      .filter((s) => s.type === 'text')
      .map((s) => s.value)
      .join('');

    expect(visibleText.toLowerCase()).not.toContain('skyrim');
    expect(visibleText.toLowerCase()).not.toContain('whiterun');
    expect(visibleText).toContain('saatlerimi harcadım');
    expect(visibleText).toContain('buglar bitmiyor');
  });

  it('handles Turkish uppercase dotted/dotless I folding (İ/I/ı/i)', () => {
    const text = "KALRADYA'DA ordu kurdum, Bannerlord'u 300 saat oynadım, İSTANBUL değil KERGİT atlıları bastı.";
    const segments = redactReviewText(text, {
      name: 'Mount & Blade II: Bannerlord',
      aliases: ['bannerlord', 'mb2'],
      extraRedactTerms: ['kalradya', 'kergit', 'taleworlds'],
    });

    const visibleText = segments
      .filter((s) => s.type === 'text')
      .map((s) => s.value)
      .join('');

    expect(visibleText).not.toMatch(/kalradya/i);
    expect(visibleText).not.toMatch(/bannerlord/i);
    expect(visibleText).not.toMatch(/kergit/i);
    expect(visibleText).toContain('ordu kurdum');
    expect(visibleText).toContain('300 saat oynadım');
  });

  it('handles short aliases with Turkish suffixes like CS2\'de, RDR2\'yi, ETS2\'de', () => {
    const text = "ETS2'de Calais yolunda tır devirdim, ets2yi arkadaşlarla oynamak çok keyifli.";
    const segments = redactReviewText(text, {
      name: 'Euro Truck Simulator 2',
      aliases: ['ets2', 'ets 2'],
      extraRedactTerms: ['calais', 'duisburg', 'scs'],
    });

    const visibleText = segments
      .filter((s) => s.type === 'text')
      .map((s) => s.value)
      .join('');

    expect(visibleText).not.toMatch(/ets2/i);
    expect(visibleText).not.toMatch(/calais/i);
    expect(visibleText).toContain('yolunda tır devirdim');
  });

  it('respects word boundaries and does not redact generic common words inside other words', () => {
    const text = 'My life changed after playing this masterpiece of storytelling and atmosphere.';
    const segments = redactReviewText(text, {
      name: 'Half-Life 2',
      aliases: ['hl2', 'half life 2'],
      extraRedactTerms: ['gordon', 'freeman', 'valve'],
    });

    const visibleText = segments
      .filter((s) => s.type === 'text')
      .map((s) => s.value)
      .join('');
    expect(visibleText).toBe(text);
    expect(getRedactionRatio(segments)).toBe(0);
  });

  it('redacts exact single-word titles like Rust or Stray while preserving unrelated words', () => {
    const segments = redactReviewText('I played Rust for 900 hours and lost all trust in humanity.', {
      name: 'Rust',
      aliases: ['rust'],
      extraRedactTerms: ['facepunch'],
    });

    const visible = segments
      .filter((s) => s.type === 'text')
      .map((s) => s.value)
      .join('');
    expect(visible).not.toMatch(/\brust\b/i);
    expect(visible).toContain('trust'); // must NOT redact 'rust' inside 'trust'!
  });
});
