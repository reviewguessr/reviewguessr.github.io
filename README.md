# ReviewGuessr

Daily and Endless Steam review guessing game powered by official Steam JSON APIs, supporting English (`en`) and Turkish (`tr`) review modes.

## Stack

- **Backend:** Node.js, TypeScript, Fastify, SQLite (`better-sqlite3` + Drizzle ORM), `sharp`
- **Frontend:** React, Vite, Tailwind CSS

## Quick Start

```bash
# 1. Install dependencies
npm --prefix server install
npm --prefix client install

# 2. Seed real Steam metadata + EN & TR reviews (rate-limited at 1 req/sec)
# Initial fast batch (top 30 games):
npm run seed -- --limit 30 --skip-seeded

# Or seed the full 210+ curated game catalog:
npm run seed -- --skip-seeded

# 3. Run in development (API on :3001, Vite on :5173)
npm run dev

# Or build and run production server (serves API + built UI on :3001)
npm run build
npm start
```

## Scripts

- `npm test` — Run unit and API integration tests (smart redactor, review filter, trigram deduplicator, opaque AES-256-GCM tokens, Daily cooldowns, Endless deck recycling).
- `npm run seed` — Rate-limited Steam seeder using cursor pagination across all-time (`filter=all`) and recent (`day_range=30`) reviews. Supports `--limit N`, `--offset N`, `--target N`, and `--skip-seeded`.
- `npm run refresh` — Weekly refresh job to ingest fresh top reviews from the past 30 days and update Steam prices/discounts.

## Legal & Rate Limiting

- Uses official Steam JSON endpoints only (`api.steampowered.com/IUserReviewsService/GetAppReviews/v1/`, `store.steampowered.com/api/appdetails`, `api.steampowered.com/ISteamUserStats/GetNumberOfCurrentPlayers/v1/`).
- No HTML scraping. Live player counts are cached in memory for 5 minutes per AppID.
- Not affiliated with Valve Corp. Data powered by Steam.
