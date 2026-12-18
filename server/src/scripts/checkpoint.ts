import fs from 'node:fs';
import { config } from '../config.js';
import { checkpointDatabaseFile } from '../db/index.js';

function main() {
  const dbPath = config.databasePath;
  if (!fs.existsSync(dbPath)) {
    console.error(`Database file not found at ${dbPath}`);
    process.exit(1);
  }
  checkpointDatabaseFile(dbPath);
  const sizeMb = (fs.statSync(dbPath).size / (1024 * 1024)).toFixed(2);
  console.log(`Checkpointed ${dbPath} cleanly (${sizeMb} MB, portable single file).`);
}

main();
