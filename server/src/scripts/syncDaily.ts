import { bootstrapDatabase } from '../db/bootstrapDb.js';
import { getDatabase } from '../db/index.js';
import { runDailySync } from '../services/dailySyncService.js';

function parseArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) return process.argv[idx + 1];
  return undefined;
}

const maxNewArg = parseArg('--max-new');
const batchArg = parseArg('--batch');
const fastDiscovery = process.argv.includes('--fast');

async function main() {
  await bootstrapDatabase();
  const { db } = getDatabase();
  const started = Date.now();
  const res = await runDailySync(db, {
    fastDiscovery,
    maxNewGames: maxNewArg ? Number(maxNewArg) : undefined,
    rotatingBatchSize: batchArg ? Number(batchArg) : 60,
  });
  const elapsed = ((Date.now() - started) / 1000).toFixed(1);
  console.log(
    `Daily sync finished in ${elapsed}s: Top 1000=${res.discovery.top1000Count}, newlySeeded=${res.backfill.processed}, refreshed=${res.refreshedCount}.`
  );
}

main().catch((err) => {
  console.error('Daily sync error:', err);
  process.exit(1);
});
