import { getDatabase } from '../db/index.js';
import { runSteamSeeder } from '../services/seederService.js';

async function main() {
  const { db } = getDatabase();
  const started = Date.now();
  console.log('Starting weekly 30-day fresh review ingest & price refresh...');

  const res = await runSteamSeeder(db, {
    recentOnly: true,
    maxPagesRecent: 2,
  });

  const elapsedSec = ((Date.now() - started) / 1000).toFixed(1);
  console.log(
    `Weekly refresh complete in ${elapsedSec}s: updated ${res.gamesProcessed} games, inserted ${res.reviewsInserted} fresh reviews.`
  );
}

main().catch((err) => {
  console.error('Refresh error:', err);
  process.exit(1);
});
