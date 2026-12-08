# Personal Assistant Backend

NestJS + TypeORM + PostgreSQL backend. Neon is supported through `DATABASE_URL`.

## Setup

```bash
cp .env.example .env
npm install
```

Set `DATABASE_URL` in `.env`, then:

```bash
npm run start:dev
```

API base: `http://localhost:3000/api`

## Endpoints

| Method | Endpoint | Description |
|---|---|---|
| GET | `/health` | Health check |
| GET | `/tasks` | List tasks |
| GET | `/tasks/:id` | Get task |
| POST | `/tasks` | Create task |
| PATCH | `/tasks/:id` | Update task |
| DELETE | `/tasks/:id` | Delete task |

## Database behavior

- Local development: TypeORM synchronization is enabled for quick initial setup.
- Production: synchronization is disabled. Generate and run migrations before deploying schema changes.
- The standalone TypeORM CLI data source is `src/database/data-source.ts`.

For production, use a migration-based deployment and review generated migrations before running them. Add authentication and user ownership before exposing task endpoints publicly.

## Environment variables

See `.env.example`. `FRONTEND_ORIGIN` accepts a comma-separated list of allowed origins.
