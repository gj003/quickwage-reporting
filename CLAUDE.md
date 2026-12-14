# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Reporting service for the QuickWage HRMS: a NestJS 12 + TypeORM + PostgreSQL API that generates
PDF (`pdfkit`) and XLSX (`exceljs`) reports. Also read `AGENTS.md` (NestJS-version notes and
first-party package pointers); the README is the unmodified Nest starter.

## Commands

Package manager is npm (`package-lock.json`).

| Task | Command |
|---|---|
| Dev server (watch) | `npm run start:dev` |
| Build | `npm run build` |
| Unit tests | `npm test` (Vitest, `**/*.spec.ts`) |
| Single test file | `npx vitest run src/app.controller.spec.ts` |
| Single test by name | `npx vitest run -t "name"` |
| E2E tests | `npm run test:e2e` (`test/*.e2e-spec.ts`, `vitest.config.e2e.ts`) |
| Lint | `npm run lint` / `npm run lint:fix` (oxlint, type-aware) |
| Format | `npm run format` / `npm run format:check` (prettier) |

Tests use Vitest with globals: mocks are `vi.fn()`, not `jest.fn()`.

## Running locally

`docker compose up` starts the app (`npm run start:dev`, host port **3001** → container 3000,
debugger on 9229), Postgres 17, and Adminer (`ADMINER_PORT`, default 8080). Config comes from
`.env` (copy `.env.example`). Swagger is served at both the default path and `/swagger`.

**Against HRMS data and logins** (the usual setup): `sh ./scripts/dev-hrms.sh` starts the HRMS stack
(expected at `../HRMS-nestjs`, override with `HRMS_DIR`) and then this service via
`docker-compose.hrms.yml`. That override joins the `hrms-nestjs_default` network, loads HRMS's
`.env.local` as an env file (same DB and `JWT_SECRET`, so HRMS access tokens work in Swagger's
Authorize), forces `DB_SYNCHRONIZE=false`, and keeps `node_modules` in a named volume.
`sh ./scripts/dev-hrms.sh test` runs the tests in the container.

Husky `pre-commit` and `pre-push` hooks run format and lint via
`docker exec report_and_analysis`, so the compose container must be running to commit/push.

## Auth

Routes opt in to auth: `@UseGuards(JwtAuthGuard)` (`src/auth/jwt-auth.guard.ts`) verifies the bearer token
with `JWT_SECRET` and loads the user. For HRMS role permissions add `PermissionGuard` after it with
`@RequirePermissions({ module, action })` (all listed are required); it loads the user's roles
onto `request.user`. Swagger bearer auth is named `JWT_AUTH_NAME`.

## Architecture

- `src/reports/` — the actual feature. `ReportService` has two modes: `generate()` builds a whole
  file in memory (returns buffer + mime + filename), and `stream()` writes directly to a `Writable`
  (e.g. the Express response) for large datasets. `typeorm-cursor.ts`'s `fromQueryBuilder()`
  turns a TypeORM `SelectQueryBuilder` into an `AsyncIterable` backed by a pg cursor (constant
  memory, honours an `AbortSignal` for client disconnects) — the intended source for `stream()`.
  `ReportsController` currently exposes sample/faker-backed endpoints for exercising the pipeline.
- `src/database/entities/` — ~500 entity files **copied from the HRMS backend** (`hrms-nestjs`),
  so this service reads the same schema. `entity-mapping.ts` discovers them by scanning the
  directory at runtime (`*.entity.ts|js`), and `DatabaseService` builds a name → repository map
  over all of them. When the HRMS schema changes, the entity copies here must be updated to match.
- `src/config/database.config.ts` — env-driven TypeORM config. Note the env var is `DB_USER`
  (not `DB_USERNAME` as in HRMS). **`DB_SYNCHRONIZE` defaults to `true` whenever `NODE_ENV` is not
  `production`** — never point a non-production instance at a shared/HRMS database without
  setting `DB_SYNCHRONIZE=false`, or TypeORM will alter its schema.
- Logging is `nestjs-pino` (pretty-printed outside production); `main.ts` adds helmet,
  compression and open CORS.

## Module system gotcha

`AGENTS.md` says the project is ESM, but `tsconfig.json` compiles to **CommonJS**,
`package.json` has no `"type": "module"`, and `entity-mapping.ts` relies on `__dirname`.
Imports are mixed (some relative imports end in `.js`, some don't). Follow the surrounding file's
style and don't switch to `import.meta.dirname`.

## Release

`.github/workflows/release-reporting.yml` builds `Dockerfile.production` and pushes
`ruchikaquickwage/quickwage-reporting:<version>` and `:latest` on pushes to `main` or
`release-hrms-report/<version>`. The branch name must match `package.json`'s `version`, so
bump `version` when cutting a release branch.

`.env.production` is tracked in git; don't copy values from it into local config.
