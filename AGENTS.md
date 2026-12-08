# Backend Agent Instructions

- Use NestJS modules, controllers, providers and DTOs; keep business logic out of controllers.
- Use TypeORM repositories through dependency injection.
- Validate all request bodies with DTO decorators and the global ValidationPipe.
- Never concatenate untrusted input into SQL.
- Never commit secrets. Read credentials from environment variables.
- Do not enable TypeORM `synchronize` in production; use migrations.
- Add authentication and ownership checks before exposing user data publicly.
- Read `.agents/skills/nestjs-typeorm-neon/SKILL.md` before substantial backend changes.
- Add tests for new business logic and API behavior.
