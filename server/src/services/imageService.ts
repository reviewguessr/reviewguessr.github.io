import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { config } from '../config.js';

/** Gameplay: scene and characters recognisable, HUD text and small logos not */
const SCREENSHOT_BLUR = 6;
/** Header art carries the game's title in huge letters, so it needs far more */
const HEADER_BLUR = 14;
/** Part of the cache file name: change it with the values above so old images are not reused */
const CACHE_TAG = 'blur6';

/**
 * Fetches and caches a Steam screenshot on disk, returning a server-side blurred JPEG buffer.
 * AppID is never exposed in the URL or HTTP response headers.
 */
export async function getBlurredClueImage(
  appid: number,
  screenshotUrl: string | null,
  headerImage: string | null,
  cacheDir: string = config.screenshotCacheDir
): Promise<Buffer | null> {
  await fs.mkdir(cacheDir, { recursive: true });
  const blurredPath = path.join(cacheDir, `${appid}_${CACHE_TAG}.jpg`);

  // Return cached blurred image if already generated
  try {
    const cached = await fs.readFile(blurredPath);
    if (cached.length > 0) return cached;
  } catch {
    // Cache miss
  }

  const candidateUrls = [
    screenshotUrl,
    headerImage,
    `https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/${appid}/header.jpg`,
  ].filter((u): u is string => Boolean(u));

  for (const url of candidateUrls) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 12000);
      let res: Response;
      try {
        res = await fetch(url, {
          headers: { 'User-Agent': 'ReviewGuessr/1.0' },
          signal: controller.signal,
        });
      } finally {
        clearTimeout(timeout);
      }

      if (!res.ok) continue;
      const rawBuf = Buffer.from(await res.arrayBuffer());
      if (rawBuf.length < 1000) continue;

      const blurred = await sharp(rawBuf)
        .resize(640, 360, { fit: 'cover', position: 'centre' })
        .blur(url === screenshotUrl ? SCREENSHOT_BLUR : HEADER_BLUR)
        .jpeg({ quality: 74, mozjpeg: true })
        .toBuffer();

      await fs.writeFile(blurredPath, blurred);
      return blurred;
    } catch {
      continue;
    }
  }

  return null;
}
