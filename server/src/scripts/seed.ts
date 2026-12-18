import { getDatabase } from '../db/index.js';
import { runSteamSeeder } from '../services/seederService.js';

function parseArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  return undefined;
}

const limitArg = parseArg('--limit');
const offsetArg = parseArg('--offset');
const targetArg = parseArg('--target');
const pagesAllArg = parseArg('--pages-all');
const pagesRecentArg = parseArg('--pages-recent');
const skipSeeded = process.argv.includes('--skip-seeded');

async function main() {
  const { db } = getDatabase();
  const started = Date.now();
  console.log('Starting ReviewGuessr Steam Seeder (1 req/sec rate limit)...');

  const res = await runSteamSeeder(db, {
    limit: limitArg ? Number(limitArg) : undefined,
    offset: offsetArg ? Number(offsetArg) : 0,
    targetPerLang: targetArg ? Number(targetArg) : 32,
    maxPagesAll: pagesAllArg ? Number(pagesAllArg) : 3,
    maxPagesRecent: pagesRecentArg ? Number(pagesRecentArg) : 2,
    skipSeeded,
  });

  const elapsedSec = ((Date.now() - started) / 1000).toFixed(1);
  console.log(
    `Seeding complete in ${elapsedSec}s: processed ${res.gamesProcessed} games, inserted ${res.reviewsInserted} vetted reviews.`
  );
}

main().catch((err) => {
  console.error('Seeder error:', err);
  process.exit(1);
});
