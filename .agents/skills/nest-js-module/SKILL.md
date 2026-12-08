---
name: nestjs-module
description: Create production-quality NestJS modules (module, controller, service, DTOs, entity/schema, repository, guards, pipes, tests, Swagger docs) following NestJS architecture and backend best practices. Use this skill whenever the user asks to create, add, scaffold or generate a NestJS module, resource, feature, API, CRUD endpoints, controller, service or domain area (e.g. "products module", "add orders API", "create users resource") in a NestJS codebase, or asks to review, refactor or fix an existing NestJS module for structure, validation, security, DI or testing problems, even if they don't say "module" explicitly.
---

# NestJS Module Skill

Create one or more **feature modules** in a NestJS project. A module owns one domain area (e.g. `products`): its controller, service, DTOs, persistence model, and tests, and exposes only what other modules need.

Goals: clean layering, strict input validation, safe output shaping, secure access control, predictable structure, and code that matches the project's existing conventions.

## Core principles (non-negotiable)

1. **Discover first, then follow the project.** Existing conventions beat this skill's defaults. Never introduce a second ORM, validation library, auth scheme or logger.
2. **Strict layering:** Controller (HTTP) → Service (business logic) → Repository/data access (persistence). No business logic in controllers. No HTTP concerns in services.
3. **Validate every input, shape every output.** DTOs with validation on the way in; response DTOs/serialization on the way out. Never return raw entities with sensitive fields.
4. **Secure by default.** Authentication and authorization on every non-public route; ownership checks on resource access.
5. **Dependency injection only.** No `new Service()`, no module-level singletons, no hidden global state.
6. **One module, one responsibility.** Explicit `imports`, `providers`, `exports`. Export only what other modules truly need.
7. **Reuse before creating.** Use existing shared decorators, guards, pipes, base classes, pagination helpers and exceptions.
8. **Keep scope tight.** Touch only what the module needs; no unrelated refactors or speculative abstractions.

## Step 0: Discover the project (always first)

Inspect the repo and record answers before writing code. Do not ask the user for things you can find.

| Question | Where to look |
|---|---|
| NestJS version, Node version, TypeScript config/strictness | `package.json`, `tsconfig.json`, `nest-cli.json` |
| HTTP adapter (Express or Fastify) | `main.ts`, `package.json` |
| Monorepo/workspace (`apps/`, `libs/`)? | `nest-cli.json`, folder layout |
| Module/folder convention (flat `src/<feature>/`, `src/modules/<feature>/`, DDD layers) | existing modules |
| Persistence (TypeORM, Prisma, Mongoose, MikroORM, Drizzle, Sequelize) and migrations approach | `package.json`, existing entities/schemas |
| Validation approach (`class-validator` + `class-transformer`, zod, nestjs-zod) | `main.ts` global pipe, existing DTOs |
| Auth (JWT, Passport, sessions, OIDC) and how the current user is obtained | `auth/` module, decorators like `@CurrentUser()` |
| Authorization model (roles, permissions/CASL, ownership) | existing guards/decorators |
| Config handling (`@nestjs/config`, validated env schema) | `app.module.ts`, `config/` |
| API docs (`@nestjs/swagger`), versioning, global prefix | `main.ts` |
| Error handling (global exception filters, custom exceptions) | `common/filters` |
| Logging (Nest `Logger`, pino, winston) | existing services |
| Shared utilities (pagination DTOs, base entity, interceptors, decorators) | `common/`, `shared/` |
| Test setup (Jest, supertest, test DB strategy) | `package.json`, existing `*.spec.ts`, `test/` |
| Lint/format/build scripts | `package.json` scripts |

If the project has `AGENTS.md`, `CLAUDE.md`, `CONTRIBUTING.md` or similar, read and obey it.

**Do not rely on memory for version-specific behavior.** Check the installed `@nestjs/*` versions and the ORM's docs for decorator names, module registration (`forFeature`, `register`), and config APIs before using them.

## Step 1: Plan the module

Briefly note (in the final summary if not before):
- Module name (kebab-case folder, plural resource name, e.g. `products`)
- Entity fields, types, constraints, relations, indexes
- Endpoints (method, path, auth requirement, roles)
- Business rules (uniqueness, state transitions, limits)
- Which other modules it depends on and what it must export
- Pagination, filtering and sorting needs
- Transactions or side effects (events, queues, emails)

If critical details are missing, make reasonable assumptions, state them, and continue. Ask only when a wrong guess would be expensive (e.g. data model or permissions).

## Step 2: Module structure

Mirror the project's convention. If none exists, use:

```
src/<module>/
  <module>.module.ts
  <module>.controller.ts
  <module>.service.ts
  <module>.repository.ts        # only if the project uses repository pattern or logic is non-trivial
  dto/
    create-<name>.dto.ts
    update-<name>.dto.ts
    <name>-query.dto.ts         # filters + pagination
    <name>-response.dto.ts
  entities/                     # or schemas/ for Mongoose, or Prisma model in schema.prisma
    <name>.entity.ts
  <module>.constants.ts         # tokens, limits, enums
  <module>.service.spec.ts
  <module>.controller.spec.ts
test/<module>.e2e-spec.ts
```

Rules:
- Files are `kebab-case`; classes are `PascalCase` with Nest suffixes (`ProductsService`, `CreateProductDto`).
- Register the module in the parent/`AppModule` `imports`.
- Cross-module access goes through the other module's **exported service**, never by importing its repository/entity internals. Import the module, not individual providers.
- Avoid circular dependencies. If you hit one, restructure (extract a shared module or use events) before reaching for `forwardRef`.
- Avoid `@Global()` modules except for true infrastructure (config, logging, db).
- See `references/templates.md` for concrete file templates.

## Step 3: Controllers (HTTP layer only)

- Thin: parse input (DTOs, pipes), call one service method, return the result. No queries, no business rules.
- Use proper HTTP semantics: `POST` create (201), `GET` read (200), `PATCH` partial update, `PUT` full replace, `DELETE` (204 or 200 per project style). Plural nouns in routes (`/products`), nested only when ownership is truly hierarchical.
- Validate path params with pipes (`ParseUUIDPipe`, `ParseIntPipe`) so malformed ids return 400, not 500.
- Use `@HttpCode`, `@ApiTags`, `@ApiOperation`, `@ApiResponse` (and auth decorators) consistently with the project's Swagger usage.
- Apply guards at controller level (`@UseGuards`) and override per route only for public endpoints, which must be explicitly marked (e.g. `@Public()`), never implicitly open.
- Return DTO/serialized objects, never raw ORM entities.
- Do not inject the request object to pull out data when a custom decorator (`@CurrentUser()`) is cleaner.

## Step 4: Services (business logic)

- All business rules live here. Services are framework-light: easy to unit test with mocked dependencies.
- Throw Nest HTTP exceptions (`NotFoundException`, `ConflictException`, `ForbiddenException`, `BadRequestException`) or the project's domain exceptions for expected failures, with safe, user-presentable messages. Do not throw raw `Error` for expected cases.
- Enforce authorization and ownership here too (e.g. `findOne` verifies the resource belongs to the user), not only in guards.
- Multi-step writes that must succeed together use a **transaction** via the ORM's mechanism. Never leave partial state.
- Handle uniqueness with DB unique constraints and translate the violation to `ConflictException`; do not rely on check-then-insert alone (race conditions).
- No N+1 queries: load relations/aggregates deliberately (joins, `include`, `populate`, batched queries).
- Side effects (emails, webhooks, queues) happen after the commit succeeds, ideally through events or a queue, not inline in the request when slow.
- Use Nest's `Logger` (or the project's logger) with context. Log failures with detail server-side; never log secrets, tokens, passwords or full PII.

## Step 5: DTOs, validation and serialization

- **Create DTO**: all required fields, validated. **Update DTO**: derive from create via `PartialType` (from `@nestjs/swagger` if Swagger is used, otherwise `@nestjs/mapped-types`) so rules stay in sync.
- With `class-validator`: decorate every field (`@IsString`, `@IsNotEmpty`, `@MinLength`, `@MaxLength`, `@IsEmail`, `@IsInt`, `@Min`, `@Max`, `@IsEnum`, `@IsUUID`, `@IsOptional`, `@ValidateNested` + `@Type` for nested objects, `@IsArray` + `each: true`). Trim strings with `@Transform` where appropriate.
- Ensure a global `ValidationPipe` with `whitelist: true`, `forbidNonWhitelisted: true`, `transform: true` (prevents mass assignment and gives typed query params). If the project's global pipe lacks this, mention it in the summary rather than silently changing global behavior.
- **Query DTO** for list endpoints: `page`, `limit` (with enforced max, e.g. 100), `sortBy` restricted to an allow-list of columns via `@IsIn`, `order` (`asc|desc`), and filters. Never pass raw query strings into ORM queries or `ORDER BY`.
- **Response DTO**: expose only intended fields. Use `class-transformer` (`@Exclude`, `@Expose`, `ClassSerializerInterceptor`) or explicit mapping functions. Passwords, hashes, tokens, internal flags never appear in responses.
- Do not use entities as DTOs, and do not reuse the create DTO as the response shape.
- Paginated responses follow one consistent shape (e.g. `{ items, total, page, limit }`); reuse the project's helper if it exists.

## Step 6: Persistence

- Follow the project's ORM exactly (entity/schema decorators, repository injection style, `forFeature` registration).
- Model constraints in the DB: `NOT NULL`, `UNIQUE`, foreign keys, indexes on filtered/sorted/joined columns, sensible column types and lengths.
- Schema changes go through **migrations** if the project uses them. Never rely on `synchronize: true` outside local dev, and never enable it.
- Use soft delete only if the project does or the requirement says so; otherwise hard delete with proper cascade rules.
- Keep queries in the service/repository, parameterized by the ORM. Never concatenate user input into raw SQL; if raw SQL is unavoidable, use bound parameters.
- Timestamps (`createdAt`, `updatedAt`) follow the project's base entity/convention.

## Step 7: Security

- Every route authenticated unless explicitly `@Public()`. Authorization via roles/permissions guard or ownership checks; never only "hide it in the UI".
- Check resource ownership/tenant scoping on read, update, delete (prevent IDOR: `GET /orders/:id` must verify the caller may access that order).
- Hash passwords with bcrypt/argon2 if the module handles them; never store or log plaintext.
- Secrets and config come from `ConfigService`/validated env, never hard-coded or committed.
- Ensure app-level protections exist (helmet, CORS allow-list, rate limiting via `@nestjs/throttler` on sensitive routes). If missing, recommend rather than silently adding global behavior.
- Validate and limit file uploads (type, size) server-side.
- Do not leak internals in errors: no stack traces, SQL errors or entity dumps in responses. Rely on (or add, if missing and in scope) a global exception filter.

## Step 8: Configuration, modules and DI

- Module `providers` list services and repositories; `exports` lists only what other modules need; `imports` lists modules (and `forFeature` registrations) it uses.
- Constructor injection with `private readonly`. Inject abstractions/tokens for external clients (`@Inject(TOKEN)`) so they can be mocked.
- Configuration through `ConfigModule`/`ConfigService` with a typed, validated schema. No `process.env` scattered in services.
- Dynamic modules (`register`, `forRoot`, `forRootAsync`) only when the module truly needs caller-supplied config.
- Keep providers stateless; request-scoped providers only when necessary (they have performance cost and propagate scope).

## Step 9: API quality

- Consistent response and error format across modules; follow the project's.
- Document every endpoint, DTO and error response with Swagger decorators if `@nestjs/swagger` is used (`@ApiProperty` on DTO fields, `@ApiBearerAuth`, response types).
- Respect existing versioning and global prefix; do not hard-code `/api/v1` in controllers if the project sets it globally.
- Idempotency: `PUT`/`DELETE` idempotent; for risky `POST`s consider idempotency keys if the project supports them.
- Use `@Query`/`@Param` DTO classes, not loose strings, for anything non-trivial.

## Step 10: Testing

- **Unit tests** (`*.service.spec.ts`): mock repositories/dependencies using `Test.createTestingModule` with `useValue`/`useMocked` providers. Cover success, not-found, conflict, forbidden, validation-related branches, and transaction/error paths.
- **Controller tests**: verify routing, guards applied, DTO validation behavior (with the real `ValidationPipe`), status codes.
- **E2E tests** (`test/*.e2e-spec.ts`, supertest): happy-path CRUD, 400 on invalid input, 401 unauthenticated, 403/404 for other users' resources, pagination. Apply the same global pipes/filters as `main.ts` in the test app.
- Tests must be deterministic and isolated: reset or isolate DB state; no reliance on test order.
- Use the project's existing test tooling; do not add new frameworks.

## Step 11: Code quality rules

- TypeScript `strict`; no `any` (use `unknown` and narrow); no `@ts-ignore` without a reason comment; no non-null assertions to silence errors.
- Small, single-purpose methods; extract when a method does more than one job or a file grows past roughly 300 lines.
- Descriptive names; booleans start with `is/has/can/should`; constants/enums instead of magic strings and numbers.
- `async/await` with proper error propagation; no floating promises; no empty `catch`; no `console.log` (use `Logger`).
- No dead code, commented-out code or unused imports/exports.
- Follow the project's ESLint/Prettier rules; do not disable rules without a reason comment.
- Do not add dependencies without need; mention any addition in the summary.

## Workflow summary

1. Discover the project and versions (Step 0).
2. Plan entities, endpoints, permissions and rules (Step 1).
3. Create the entity/schema and migration (if the project uses migrations).
4. Create DTOs (create, update, query, response).
5. Create the repository (if applicable) and service with business rules, transactions, error handling.
6. Create the controller with guards, pipes, Swagger docs.
7. Create the module file and register it in the parent module.
8. Write unit and e2e tests.
9. Run the project's build, lint and tests; fix everything you introduced.
10. Reason through: unauthenticated call, another user's resource, invalid body, duplicate create, missing id, large `limit`.

## Final checklist (verify before finishing)

- [ ] Follows existing conventions; no competing libraries introduced
- [ ] Controller thin; logic in service; persistence in repository/ORM layer
- [ ] All inputs validated via DTOs; global `ValidationPipe` uses `whitelist`/`forbidNonWhitelisted`/`transform`
- [ ] Path params validated with pipes; query sort fields allow-listed; `limit` capped
- [ ] Responses shaped via response DTO/serialization; no sensitive fields exposed
- [ ] Auth guard on all non-public routes; ownership/role checks in place
- [ ] Expected errors use proper HTTP exceptions; no internal details leaked
- [ ] Multi-step writes are transactional; unique constraints in DB
- [ ] No N+1 queries; indexes for filtered/sorted columns
- [ ] Module `imports`/`providers`/`exports` minimal and correct; no circular deps
- [ ] Config via `ConfigService`; no hard-coded secrets; no `process.env` in services
- [ ] Swagger decorators added (if used)
- [ ] Unit and e2e tests added and passing; build and lint pass
- [ ] No `any`, no stray `console.log`, no unused code

## Final response to the user

Keep it short: files created/changed (grouped), endpoints added (method + path + auth), assumptions made, dependencies added (if any), global behaviors noticed as missing (helmet, throttling, exception filter, pipe options) and recommended but not changed, and commands run with results.

## Things to avoid

- Business logic or DB queries in controllers
- Returning entities directly or exposing password hashes/internal fields
- Missing `whitelist` validation (mass assignment)
- Raw user input in sort/order/filter or raw SQL
- `synchronize: true` in production; schema changes without migrations
- Check-then-insert without a unique constraint
- `forwardRef` as a first resort; `@Global()` for feature modules
- Importing another module's repository/entity internals
- Swallowing errors or throwing generic `Error` for expected failures
- Guessing version-specific APIs instead of checking the installed version
- Over-engineering (generic base services/factories) for a single module