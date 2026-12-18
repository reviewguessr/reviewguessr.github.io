import crypto from 'node:crypto';
import { config } from '../config.js';

export interface RoundTokenPayload {
  mode: 'daily' | 'endless';
  lang: 'en' | 'tr';
  appid: number;
  reviewId: number;
  clueReviewId: number | null;
  challengeDate?: string;
  challengeNumber?: number;
  roundIndex?: number;
  sessionId?: string;
  iat: number;
}

function getKey(secret: string): Buffer {
  return crypto.createHash('sha256').update(secret).digest();
}

/**
 * Encrypts round payload into an opaque URL-safe Base64 token using AES-256-GCM.
 * Prevents DevTools inspection of appid, reviewId, or clueReviewId.
 */
export function encryptRoundToken(
  payload: RoundTokenPayload,
  secret: string = config.tokenSecret
): string {
  const key = getKey(secret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  // Format: [12-byte IV][16-byte AuthTag][Ciphertext]
  return Buffer.concat([iv, authTag, encrypted]).toString('base64url');
}

/**
 * Decrypts and authenticates an opaque round token. Returns null if tampered or invalid.
 */
export function decryptRoundToken(
  token: string,
  secret: string = config.tokenSecret
): RoundTokenPayload | null {
  try {
    const buf = Buffer.from(token, 'base64url');
    if (buf.length < 29) return null;
    const iv = buf.subarray(0, 12);
    const authTag = buf.subarray(12, 28);
    const ciphertext = buf.subarray(28);

    const key = getKey(secret);
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    const parsed = JSON.parse(decrypted.toString('utf8')) as RoundTokenPayload;
    if (
      typeof parsed.appid !== 'number' ||
      typeof parsed.reviewId !== 'number' ||
      (parsed.mode !== 'daily' && parsed.mode !== 'endless')
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
