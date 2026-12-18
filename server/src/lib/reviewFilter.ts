import { isSpoiler, isWrongLanguage } from './reviewSignals.js';

export type SupportedLang = 'en' | 'tr';

export interface FilterResult {
  accepted: boolean;
  reason?: string;
  cleanedText: string;
  qualityScore: number;
}

export interface RawSteamReviewInput {
  text: string;
  language: SupportedLang;
  votesUp: number;
  votesFunny: number;
}

// Box drawing, block elements, Braille, geometric shapes, dingbats, emoticons
const ASCII_ART_UNICODE_RE =
  /[\u2500-\u257F\u2580-\u259F\u25A0-\u25FF\u2600-\u27BF\u2800-\u28FF\u2B00-\u2BFF\u{1F300}-\u{1FAFF}]/u;

// Checklist / scorecard copy-paste markers
const CHECKLIST_MARKERS_RE =
  /[☐☑☒✅❌⬜⬛★☆⭐✓✔✗✘]|---+\s*[\[{]|\[\s*[xX✓✔]?\s*\]\s*[A-Za-zÇĞİÖŞÜçğıöşü]|---+\s*\{/i;

// Common multi-section scorecard keywords
const SCORECARD_SECTION_RE =
  /(?:graphics|gameplay|audio|story|audience|difficulty|grind|pc requirements|bugs|game time|price|grafikler|oynanış|hikaye|sesler|zorluk|fiyat|hatalar)\s*[:}\]]/gi;

// URLs and spammy award-farming templates
const URL_RE = /(?:https?:\/\/|www\.|discord\.gg\/|twitch\.tv\/|youtu\.?be)/i;
const SPAM_TEMPLATE_RE =
  /(?:steam\s*points|steam\s*award|give\s*me\s*award|puan\s*atın|ödül\s*ver|beğen\s*geç|copy\s*and\s*paste|pet\s+the\s+cat|scroll\s+past|1\s+like\s*=|this\s+review\s+is\s+locked)/i;

// Non-Latin scripts that shouldn't appear in EN or TR reviews (Cyrillic, CJK, Arabic, Thai, Korean, Greek)
const FOREIGN_SCRIPT_RE =
  /[\u0400-\u04FF\u3040-\u30FF\u3400-\u4DBF\u4E00-\u9FFF\uAC00-\uD7AF\u0600-\u06FF\u0E00-\u0E7F]/g;

// Repeated symbol / divider runs like =====, -----, *****, _____
const REPEATED_SYMBOL_RE = /([^\p{L}\p{N}\s])\1{4,}/u;
// Repeated ASCII art runs like /\/\/\ or |_|_| or .-.-.-
const ASCII_PATTERN_RE = /(?:[|\\/_~`^=#*+-]\s*){6,}/;

/**
 * Strip Steam BBCode tags and normalize whitespace cleanly.
 */
export function cleanSteamReviewText(raw: string): string {
  let text = raw;
  // Reject-worthy BBCode blocks ([code], [table], [img]) are turned into markers or stripped
  text = text.replace(/\[(?:url|img|code|table|quote|spoiler|h1|h2|h3|b|i|u|strike|noparse|list|\*)(?:=[^\]]*)?\]/gi, ' ');
  text = text.replace(/\[\/(?:url|img|code|table|quote|spoiler|h1|h2|h3|b|i|u|strike|noparse|list)\]/gi, ' ');

  // Normalize CRLF -> LF
  text = text.replace(/\r\n?/g, '\n');

  // Preserve original text for newline/spacing checks before collapsing
  return text.trim();
}

export function collapseDisplayWhitespace(text: string): string {
  return text
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function evaluateReview(input: RawSteamReviewInput): FilterResult {
  const raw = input.text ?? '';

  // Reject raw BBCode tables/images/code blocks immediately
  if (/\[(?:table|img|code)\b/i.test(raw)) {
    return { accepted: false, reason: 'bbcode_block', cleanedText: '', qualityScore: 0 };
  }

  // Check raw excessive spacing/alignment typical of ASCII art
  if (/[ \t]{4,}/.test(raw)) {
    return { accepted: false, reason: 'excessive_spaces', cleanedText: '', qualityScore: 0 };
  }

  const lines = raw.replace(/\r\n?/g, '\n').split('\n');
  if (lines.length > 6) {
    return { accepted: false, reason: 'too_many_lines', cleanedText: '', qualityScore: 0 };
  }

  // Check for ASCII art / Unicode block / Braille / emoji symbols
  if (ASCII_ART_UNICODE_RE.test(raw)) {
    return { accepted: false, reason: 'ascii_or_unicode_art', cleanedText: '', qualityScore: 0 };
  }

  if (CHECKLIST_MARKERS_RE.test(raw)) {
    return { accepted: false, reason: 'checklist_template', cleanedText: '', qualityScore: 0 };
  }

  const scorecardMatches = raw.match(SCORECARD_SECTION_RE);
  if (scorecardMatches && scorecardMatches.length >= 2) {
    return { accepted: false, reason: 'scorecard_template', cleanedText: '', qualityScore: 0 };
  }

  if (URL_RE.test(raw)) {
    return { accepted: false, reason: 'contains_url', cleanedText: '', qualityScore: 0 };
  }

  if (SPAM_TEMPLATE_RE.test(raw)) {
    return { accepted: false, reason: 'spam_template', cleanedText: '', qualityScore: 0 };
  }

  if (REPEATED_SYMBOL_RE.test(raw) || ASCII_PATTERN_RE.test(raw)) {
    return { accepted: false, reason: 'ascii_pattern', cleanedText: '', qualityScore: 0 };
  }

  const cleaned = collapseDisplayWhitespace(cleanSteamReviewText(raw));

  // Strict length constraints: 45 to 320 chars
  if (cleaned.length < 45) {
    return { accepted: false, reason: 'too_short', cleanedText: cleaned, qualityScore: 0 };
  }
  if (cleaned.length > 320) {
    return { accepted: false, reason: 'too_long', cleanedText: cleaned, qualityScore: 0 };
  }

  // Foreign script check
  const foreignChars = cleaned.match(FOREIGN_SCRIPT_RE);
  if (foreignChars && foreignChars.length / cleaned.length > 0.05) {
    return { accepted: false, reason: 'wrong_script', cleanedText: cleaned, qualityScore: 0 };
  }

  // Steam files reviews under the language the author picked, not the one they wrote in
  if (isWrongLanguage(cleaned, input.language)) {
    return { accepted: false, reason: 'wrong_language', cleanedText: cleaned, qualityScore: 0 };
  }

  // Checked on the raw text: cleaning strips [spoiler] tags and would expose what they hide
  if (isSpoiler(raw)) {
    return { accepted: false, reason: 'spoiler', cleanedText: cleaned, qualityScore: 0 };
  }

  // Alphanumeric vs symbol ratio & whitespace ratio
  const totalLen = cleaned.length;
  const letterDigits = (cleaned.match(/[\p{L}\p{N}]/gu) ?? []).length;
  const spaces = (cleaned.match(/\s/g) ?? []).length;
  const punctuationAndSymbols = totalLen - letterDigits - spaces;

  if (spaces / totalLen > 0.35) {
    return { accepted: false, reason: 'excessive_whitespace_ratio', cleanedText: cleaned, qualityScore: 0 };
  }

  if (letterDigits / totalLen < 0.62) {
    return { accepted: false, reason: 'low_alphanumeric_ratio', cleanedText: cleaned, qualityScore: 0 };
  }

  if (punctuationAndSymbols / totalLen > 0.18) {
    return { accepted: false, reason: 'high_symbol_ratio', cleanedText: cleaned, qualityScore: 0 };
  }

  // Reject single-character spam or low unique character diversity (e.g. "aaaaaaaaaaaa...")
  const uniqueLetters = new Set(cleaned.toLowerCase().replace(/[^a-zçğıöşü]/g, '')).size;
  if (uniqueLetters < 9) {
    return { accepted: false, reason: 'low_entropy', cleanedText: cleaned, qualityScore: 0 };
  }

  // Must have at least 7 words
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length < 7) {
    return { accepted: false, reason: 'too_few_words', cleanedText: cleaned, qualityScore: 0 };
  }

  // Reject ratings-only lines like "10/10 10/10 10/10"
  const scoreRatios = cleaned.match(/\b\d+\s*\/\s*10\b/g);
  if (scoreRatios && scoreRatios.length >= 3) {
    return { accepted: false, reason: 'scorecard_numbers', cleanedText: cleaned, qualityScore: 0 };
  }

  // Quality score prioritizes high votes_up and votes_funny + sweet-spot length (80..230 chars)
  const votesUpScore = Math.log1p(Math.max(0, input.votesUp)) * 2.2;
  const votesFunnyScore = Math.log1p(Math.max(0, input.votesFunny)) * 1.5;
  const idealCenter = 155;
  const dist = Math.abs(cleaned.length - idealCenter);
  const lengthBonus = Math.max(0, 1.5 - dist / 120);

  const qualityScore = Number((votesUpScore + votesFunnyScore + lengthBonus).toFixed(4));

  return {
    accepted: true,
    cleanedText: cleaned,
    qualityScore,
  };
}
