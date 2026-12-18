import { foldText } from './redactor.js';
import type { SupportedLang } from './reviewFilter.js';

/**
 * Very common function words per language. Counting them is enough to tell which language a
 * 45..320 char Steam review was really written in: Steam only stores the language the author
 * picked in the dropdown, so "turkish" reviews are regularly written in English.
 * Words are stored folded (no Turkish diacritics). Words shared between languages are left out.
 */
const FUNCTION_WORDS: Record<string, ReadonlySet<string>> = {
  en: new Set(
    ('the and is are was were this that you your it its with of for to my not have has had but they ' +
      'if when what who how why there their just all get can will would about from out more than then ' +
      'dont im ive cant doesnt didnt youre thats').split(' ')
  ),
  tr: new Set(
    ('bir bu ve cok ama icin daha gibi kadar ben var yok degil ne mi abi amk ki da de ile her sey ' +
      'oyun oyunu oyunun oyunda oyuna oyunlar oyundur guzel iyi kotu sonra once hic biraz bile sadece ' +
      'olan olarak oldu olur oluyor hala artik eger kesinlikle gercekten tavsiye en o bunu boyle nasil ' +
      'ya mu cunku ancak yine tam').split(' ')
  ),
  es: new Set('el los las una es muy pero por con del juego esta como mas para lo sus este'.split(' ')),
  pt: new Set('o os um uma muito mas com nao jogo esta voce mais isso para pra ao dos'.split(' ')),
  fr: new Set('le les une est tres mais pour avec dans jeu et pas je vous sur ce qui'.split(' ')),
  de: new Set('der das und ist ein eine nicht spiel mit sehr aber ich auch auf wenn zu es'.split(' ')),
  it: new Set('il gli una molto gioco che non sono della questo piu anche ma di per'.split(' ')),
  pl: new Set('jest gra nie sie na ale bardzo to w z jak gry polecam'.split(' ')),
  id: new Set('yang dan ini itu di nya gak ga banget bagus udah aja gua main buat'.split(' ')),
};

function wordsOf(text: string): string[] {
  return foldText(text)
    .replace(/['’`]/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/**
 * True when the text is clearly written in some other language than the one it is filed under.
 * Short or ambiguous texts get the benefit of the doubt.
 */
export function isWrongLanguage(text: string, expected: SupportedLang): boolean {
  const words = wordsOf(text);
  const count = (lang: string) => words.reduce((n, w) => n + (FUNCTION_WORDS[lang].has(w) ? 1 : 0), 0);

  const own = count(expected);
  // Letters that English does not have are strong evidence for Turkish
  const turkishLetters = (text.match(/[ğĞşŞıİ]/g) ?? []).length;
  if (expected === 'en' && turkishLetters >= 3 && count('tr') >= own) return true;

  for (const lang of Object.keys(FUNCTION_WORDS)) {
    if (lang === expected) continue;
    const other = count(lang);
    if (other >= 3 && other > own) return true;
    // Whole Turkish review without a single Turkish letter or function word
    if (expected === 'tr' && lang === 'en' && other >= 2 && own === 0 && turkishLetters === 0) return true;
  }
  return false;
}

const SPOILER_TAG_RE = /\[spoiler\]/i;
const SPOILER_WORD_RE = /\bspo(?:i|y)ler/;
// "no spoilers", "spoiler free", "spoiler yok/vermeden/yemeden" all mean the opposite
const SPOILER_NEGATED_RE =
  /\b(?:no|non|without|avoid|any|zero|minor|less|heavy|watch|spoiler alert:)\s+spo(?:i|y)ler|spo(?:i|y)lers?[\s-]*(?:free|friendly|less|yok|olmasin|suz|siz|vermeden|vermeyece\w*|vermiy\w*|yemeden|yemeyin|will happen)/;

// Plot-ending phrases. Matched on folded text, so no Turkish diacritics here.
const PLOT_SPOILER_RES: RegExp[] = [
  /\bolum sahne/,
  /\b(?:sonunda|finalde|finalinde|en sonda|oyunun sonu\w*)\b[^.!?]{0,60}\b(?:oluyor|olmesi\w*|oldu(?:ruyor|ruluyor|rdu|ruldu)\w*|ihanet|olmus|intihar)\b(?=.*\b(?:karakter|adam|kiz|kardes|baba|anne|ogl|kahraman|olum|ihanet|intihar)\w*)/,
  /\b(?:meger|aslinda)\b[^.!?]{0,50}\b(?:katil|oluymus|kotu adam|babasiymis|kardesiymis)/,
  /\b(?:dies|is killed|gets killed|betrays|sacrifices)\b[^.!?]{0,30}\b(?:at|in|near)\s+the\s+(?:end|ending|finale)\b/,
  /\bwhen\s+(?!i\b|you\b|your\b|it\b|the game\b|my\b|someone\b|everyone\b)[a-z]{3,}\s+(?:dies|died|betray\w*)\b/,
  /\bthe\s+(?:killer|murderer|culprit|traitor)\s+(?:is|was|turns out)\b/,
  /\b(?:death|suicide|betrayal)\s+of\s+(?!a\b|the player\b|your\b|my\b)[a-z]{3,}\b[^.!?]{0,40}\b(?:ending|end|cried|made me)\b/,
];

/** True when the review gives away the plot, or the author marked part of it as a spoiler. */
export function isSpoiler(rawText: string): boolean {
  if (SPOILER_TAG_RE.test(rawText)) return true;
  const folded = foldText(rawText).replace(/\s+/g, ' ');
  if (SPOILER_WORD_RE.test(folded) && !SPOILER_NEGATED_RE.test(folded)) return true;
  return PLOT_SPOILER_RES.some((re) => re.test(folded));
}

/** Rough stem, so "kule/kuleler" or "trains/training" count as the same topic. */
export function topicTokens(text: string, lang: SupportedLang): string[] {
  const out = new Set<string>();
  for (const w of foldText(text).split(/[^a-z]+/)) {
    if (w.length < 3) continue;
    if (lang === 'tr') out.add(w.slice(0, 5));
    else out.add(w.length > 5 ? w.replace(/(?:ing|ed|es|s|ly)$/, '') : w);
  }
  return Array.from(out);
}

export interface TopicDoc {
  appid: number;
  /** Review text with the redacted parts removed, i.e. only what the player can read. */
  visibleText: string;
}

/**
 * Scores how much a review tells you about *which* game it is (0 = "great game, 10/10",
 * higher = mentions things that keep coming up in this game's reviews and rarely elsewhere).
 * No word lists: what is "generic" is learned from the whole review corpus of one language.
 */
export function scoreSpecificity(docs: TopicDoc[], lang: SupportedLang): number[] {
  const tokenized = docs.map((d) => topicTokens(d.visibleText, lang));
  const usage = new Map<string, Map<number, number>>();
  const reviewsPerGame = new Map<number, number>();

  docs.forEach((d, i) => {
    reviewsPerGame.set(d.appid, (reviewsPerGame.get(d.appid) ?? 0) + 1);
    for (const tok of tokenized[i]) {
      const byGame = usage.get(tok) ?? new Map<number, number>();
      byGame.set(d.appid, (byGame.get(d.appid) ?? 0) + 1);
      usage.set(tok, byGame);
    }
  });

  const gameCount = reviewsPerGame.size;
  return docs.map((d, i) => {
    const points: number[] = [];
    for (const tok of tokenized[i]) {
      const byGame = usage.get(tok)!;
      if (byGame.size / gameCount > 0.08) continue; // said about every game
      const total = Array.from(byGame.values()).reduce((a, b) => a + b, 0);
      const sameGame = (byGame.get(d.appid) ?? 1) - 1;
      if (sameGame >= 1) {
        const inGame = sameGame / Math.max(1, (reviewsPerGame.get(d.appid) ?? 1) - 1);
        const overall = Math.max(1, total - 1) / docs.length;
        points.push(Math.min(3, Math.log2(1 + inGame / overall) / 1.5));
      } else if (total >= 2) {
        points.push(0.4); // real but uncommon word: some content, weak hint
      }
    }
    return points.sort((a, b) => b - a).slice(0, 5).reduce((a, b) => a + b, 0);
  });
}
