import { bootstrapDatabase } from '../db/bootstrapDb.js';
import { getDatabase } from '../db/index.js';
import { runTop1000Discovery } from '../services/discoveryService.js';

const fastMode = process.argv.includes('--fast');

async function main() {
  await bootstrapDatabase();
  const { db } = getDatabase();
  const started = Date.now();
  const res = await runTop1000Discovery(db, { fastMode });
  const elapsed = ((Date.now() - started) / 1000).toFixed(1);
  console.log(
    `Discovery finished in ${elapsed}s: ${res.top1000Count} games in Top 1,000 (+${res.newlyInserted} new, ${res.updatedCount} updated).`
  );
}

main().catch((err) => {
  console.error('Discovery error:', err);
  process.exit(1);
});
