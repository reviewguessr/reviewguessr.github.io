import { bootstrapDatabase } from '../db/bootstrapDb.js';
import { getDatabase } from '../db/index.js';
import { pregenerateUpcomingDailies } from '../services/dailySyncService.js';

function parseArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) return process.argv[idx + 1];
  return undefined;
}

const daysAheadArg = parseArg('--days');

async function main() {
  await bootstrapDatabase();
  const { db } = getDatabase();
  const daysAhead = daysAheadArg ? Number(daysAheadArg) : 3;
  const res = await pregenerateUpcomingDailies(db, { daysAhead });
  console.log(
    `Daily pre-generation complete: ${res.generated.length} generated, ${res.skipped.length} preserved.`
  );
}

main().catch((err) => {
  console.error('Pregen daily error:', err);
  process.exit(1);
});
