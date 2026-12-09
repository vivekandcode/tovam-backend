---
name: run-tovam-backend
description: Run, build, and drive the tovam-backend NestJS API server. Use when asked to "run the backend", "start the server", "build", "test", or "screenshot the API".
---

# Run tovam-backend

NestJS + TypeORM + PostgreSQL (Neon) backend. API base: `http://localhost:3000/api`.

## Prerequisites

```bash
# Node.js 18+ and npm
node --version
npm --version
```

## Setup

```bash
cd /home/vivek-kandoliya/Projects/AI-Assistent/tovam-backend

# Copy env if missing
cp .env.example .env

# Install deps (already present if node_modules exists)
npm install
```

## Build

```bash
npm run build
```

## Run (agent path)

Start the dev server in background:

```bash
npm run start:dev > /tmp/server.log 2>&1 &
sleep 10
```

Verify health:

```bash
curl -s http://localhost:3000/api/health
# Expected: {"status":"ok","service":"personal-assistant-backend",...}
```

Stop server:

```bash
pkill -f "nest start"
```

## Run (human path)

```bash
npm run start:dev
```

Opens on `http://localhost:3000/api`. Press Ctrl-C to stop.

## Test

```bash
npx jest --config jest.config.js 2>/dev/null || npm test
```

## Gotchas

- **Global prefix is `/api`** — health is at `/api/health`, not `/health`.
- **Database URL uses Neon** — requires `sslmode=require`. Check `.env` has valid `DATABASE_URL`.
- **No auto-sync in prod** — `synchronize: false`. Use migrations for schema changes.
- **AI_ENCRYPTION_KEY must be ≥16 chars** — app throws 500 if not configured.
- **JWT_SECRET required** — auth fails without it.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `Cannot GET /health` | Use `/api/health` instead |
| `AI_ENCRYPTION_KEY is not configured` | Set `AI_ENCRYPTION_KEY` in `.env` (≥16 chars) |
| `No active AI provider API key configured` | Create an AI config via `/api/ai/configs` |
| DB connection timeout | Check `DATABASE_URL` and network connectivity to Neon |
| `npm run build` fails | Run `npm install` first, check TypeScript errors |