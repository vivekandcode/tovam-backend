---
name: nestjs-typeorm-neon
description: Project conventions for the Personal Assistant NestJS, TypeORM and Neon PostgreSQL backend.
---

# NestJS + TypeORM + Neon Skill

## Stack
- NestJS 10, TypeScript
- TypeORM 0.3
- PostgreSQL through `pg`
- Neon-compatible `DATABASE_URL`

## Architecture
- One feature per NestJS module.
- Controllers handle HTTP mapping only.
- Services contain business logic.
- DTOs validate incoming payloads.
- Entities describe persistence models.
- Inject repositories with `@InjectRepository`.
- Keep database configuration in `src/database/`.

## Database rules
1. Use `DATABASE_URL`; never hardcode credentials.
2. Require TLS for hosted Neon connections.
3. Use `synchronize: true` only in local development.
4. Use TypeORM migrations in production.
5. Prefer UUID primary keys.
6. Add indexes for frequently queried/filter columns.
7. Use transactions when a business operation changes multiple records.
8. Avoid logging connection strings or secrets.

## API rules
1. Use `/api` global prefix.
2. Validate DTOs with `class-validator`.
3. Enable whitelist and forbid unknown properties.
4. Return appropriate HTTP status codes.
5. Add authentication and per-user authorization before production exposure.
6. Configure CORS using `FRONTEND_ORIGIN`, not wildcard origins in production.

## Quality checks
- Run `npm run build`.
- Run relevant tests.
- Review migration behavior before deploying schema changes.
