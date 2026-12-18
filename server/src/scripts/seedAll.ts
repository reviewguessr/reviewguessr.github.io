import { bootstrapDatabase } from '../db/bootstrapDb.js';
import { getDatabase } from '../db/index.js';
import { runResumableBackfill } from '../services/dailySyncService.js';

function parseArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && idx + 1 < process.argv.length) return process.argv[idx + 1];
  return undefined;
}

const limitArg = parseArg('--limit');
const targetArg = parseArg('--target');

async function main() {
  await bootstrapDatabase();
  const { db } = getDatabase();
  const started = Date.now();
  const res = await runResumableBackfill(db, {
    limit: limitArg ? Number(limitArg) : undefined,
    targetPerLang: targetArg ? Number(targetArg) : 28,
  });
  const elapsed = ((Date.now() - started) / 1000).toFixed(1);
  console.log(
    `Backfill finished in ${elapsed}s: ${res.processed} games seeded (+${res.insertedEn} EN, +${res.insertedTr} TR, ${res.skippedNonGames} non-games excluded).`
  );
}

main().catch((err) => {
  console.error('Backfill error:', err);
  process.exit(1);
});
