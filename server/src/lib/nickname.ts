import { foldText } from './redactor.js';

export const NICKNAME_MIN_LEN = 3;
export const NICKNAME_MAX_LEN = 5;

// Strictly 3-5 chars: ASCII letters, Turkish letters, digits, underscore, hyphen, dot.
const ALLOWED_NICKNAME_RE = /^[A-Za-z0-9çğıöşüÇĞİÖŞÜ_.-]{3,5}$/;

// Basic EN + TR profanity / slur blocklist (matched after Turkish-aware folding)
const BLOCKED_TERMS = new Set([
  'fuck',
  'shit',
  'cunt',
  'bitch',
  'dick',
  'cock',
  'pussy',
  'slut',
  'whore',
  'fag',
  'fagg',
  'nigg',
  'niga',
  'nazi',
  'rape',
  'porn',
  'anal',
  'anus',
  'cum',
  'jizz',
  'kys',
  'sik',
  'sikt',
  'sikim',
  'siker',
  'amk',
  'aq',
  'amq',
  'amc',
  'amcik',
  'orosp',
  'oc',
  'o.c',
  'o_c',
  'pic',
  'yarr',
  'yarak',
  'got',
  'gote',
  'gotun',
  'ibne',
  'kahpe',
  'pezev',
  'mal',
  'geriz',
  'bok',
  'tasak',
  'yavsk',
  'serefs',
]);

export interface NicknameValidationResult {
  valid: boolean;
  nickname?: string;
  error?: string;
}

export function validateNickname(raw: unknown): NicknameValidationResult {
  if (typeof raw !== 'string') {
    return { valid: false, error: 'Nickname is required' };
  }

  const trimmed = raw.trim();

  // Reject HTML / script attempts explicitly
  if (/[<>]/.test(trimmed)) {
    return { valid: false, error: 'Invalid characters in nickname' };
  }

  if (trimmed.length < NICKNAME_MIN_LEN || trimmed.length > NICKNAME_MAX_LEN) {
    return {
      valid: false,
      error: `Nickname must be ${NICKNAME_MIN_LEN}-${NICKNAME_MAX_LEN} characters`,
    };
  }

  if (!ALLOWED_NICKNAME_RE.test(trimmed)) {
    return {
      valid: false,
      error: 'Only letters, numbers, _, -, and . are allowed',
    };
  }

  const folded = foldText(trimmed);
  const alphaOnly = folded.replace(/[^a-z]/g, '');

  for (const term of BLOCKED_TERMS) {
    if (folded === term || alphaOnly === term) {
      return { valid: false, error: 'Nickname is not allowed' };
    }
    if (term.length >= 4 && (folded.includes(term) || alphaOnly.includes(term))) {
      return { valid: false, error: 'Nickname is not allowed' };
    }
  }

  return { valid: true, nickname: trimmed };
}
