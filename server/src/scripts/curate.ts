import { bootstrapDatabase } from '../db/bootstrapDb.js';
import { getDatabase } from '../db/index.js';
import { curateReviews } from '../services/curatorService.js';

async function main() {
  await bootstrapDatabase();
  curateReviews(getDatabase().db);
}

main().catch((err) => {
  console.error('Curation error:', err);
  process.exit(1);
});
