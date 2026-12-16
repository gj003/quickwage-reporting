# AGENTS.md

## Repository coding instructions

Apply these instructions in every session and to all added or updated code.

- Generate human-readable entity codes (for example GOAL_0001) in database entities using the existing generatePrefixedCode utility. Do not create another number/code generator.
- Do not use the crypto library; replace it with bcrypt wherever hashing is required, using the existing helpers. Do not substitute irreversible bcrypt hashes for required credential encryption or provider signatures; explain any such conflict.
- Goals and performance-review primary keys must use entity-specific names such as performance_review_template_id, rather than id.
- Define request/response DTOs and contracts in the relevant DTO files. Do not define interfaces or DTOs in controllers, services, or interface files. Move affected goals/performance-review contracts into their respective DTOs.
- created_at, updated_at and deleted_at are readonly entity columns managed by the database/ORM. Do not assign these values in controllers or services; add database defaults/triggers where needed.
- Extend the existing pagination DTOs for paginated requests/responses. Collection GET APIs must support filters and pagination; test filter/search results.
- Store database entity enum-like values as varchar, not database enums.
- Reuse centralized error handling (the registered global AllExceptionsFilter); do not duplicate generic handleError handlers per service. Provider reconciliation may catch failures to persist its explicit synchronization state.
- Add ApiOperation and ApiOkResponse to API handlers, including goals and performance-review APIs; document created responses where applicable.
- Use the existing HasPermission decorator on every API. Do not implement a new permission helper or decorator.
- Add useful structured service logs without secrets or sensitive message contents.
- Use DatabaseService wrappers for entity CRUD and transactions.
- Delete APIs must soft-delete records unless hard deletion is explicitly requested.
- Put entity files directly in src/database/entities, not subdirectories.
- Every entity must have an indexed company_id relation for tenancy. Take company_id from the authenticated user when creating records and scope reads/writes to that company.
- Add required entity relations and explicit entity-specific primary key column names.
- Add request/response DTO Swagger schemas with faker examples, including valid object and array examples.
- Add tests for every added/updated scenario, including valid/invalid requests, response contracts, tenancy, filters/search, pagination, and migrations when applicable.

Apply these rules to the requested scope. Do not silently expand a feature task into a repository-wide legacy schema refactor.

### How these rules map to this repository

Some names above come from the HRMS backend. In this reporting service:

- The permission decorator is `@RequirePermissions({ module, action })` from `src/auth/auth.decorators.ts`, enforced by `PermissionGuard` after `JwtAuthGuard` (`@UseGuards(JwtAuthGuard, PermissionGuard)`). It requires ALL listed permissions, where HRMS's `@HasPermission` is any-of. Use it as the existing decorator; do not add another.
- No global `AllExceptionsFilter` is registered here yet. Throw Nest `HttpException`s and let Nest's default handling respond; do not add per-service `handleError` wrappers.
- The pagination DTOs are `PaginationRequestDTO` and `PaginatedResponseDTO` in `src/common/classes/pagination.dto.ts`.
- Successful responses are wrapped by `SuccessResponseInterceptor`; set `res.locals.message` for the message.

## Compliance checks for generated changes

- Before reporting completion, audit every added or changed API against these rules. Follow the existing `paginationRequestDTO` and `PaginatedResponseDTO` names; do not introduce a duplicate PaginationDTO abstraction.
- Keep internal contracts, including permission payload types and uploaded-document shapes, in the appropriate `*.dto.ts` files as well as public request/response DTOs.
- For new PostgreSQL tables, use the single initial schema and additive deployment workflow described below; add tests proving database-managed timestamp defaults and update triggers work for direct SQL, not just ORM writes. `deleted_at` stays nullable until an explicit soft delete; do not set it at creation.
- Rules apply to new and modified code in this repository. Report untouched legacy violations separately rather than claiming the entire repository complies. A broader legacy schema refactor must be explicitly in scope.

## Report features required for every new report

Every new report (in any module, not only expenses) must ship with the same capabilities as the
expense reports in `src/reports/expense/`. Reuse that implementation; do not build parallel
versions per module.

- **Run**: a paginated JSON endpoint (extend `PaginationRequestDTO` / `PaginatedResponseDTO`) with the
  report's filters and `search`. Rows come from a report definition (columns with key, label, kind),
  never from ad-hoc shaping in controllers. Reject filters the report does not support.
- **Columns**: expose `GET …/{type}/columns` (key, label, kind, position, default_visible) and accept
  a `columns` selection (choose and order) on run, export and schedule. Validate keys against the
  definition.
- **Download**: export through `ReportExportService` (`report_export_jobs`): return the file when it is
  ready quickly, otherwise an in-progress message, then notify the requester (inbox + push, no file URL
  or report data in the message) when it is ready or failed.
- **Saved views**: support Save As New, Save, **Rename** and set/clear **Default** through
  `ReportSavedViewService` (`report_saved_views`): filters, visible columns in order,
  `show_column_filters`, `is_default`. Views are per user and report, names unique per user and report
  (case-insensitive, 409 on clash), one default per user and report, soft delete.
- **Scheduling**: register the report so it appears in the schedule options
  (`GET …/schedules/options`) and can be scheduled through `ReportScheduleService`
  (`report_schedules`, `report_schedule_runs`): Daily/Weekly/Monthly, time and IANA time zone,
  recipients and CC (active employees of the same company), email subject (max 50) and note (max 250),
  format, filters/columns or a saved view, pause/resume, edit, soft delete, and View Logs (next
  trigger, last modified by, created, delivery history). The scheduler re-checks the owner's access
  before each send.
- Every report, view and schedule API uses `@RequirePermissions` with the report's permission and takes
  company/user from the token. Add tests for run, columns, export, views (including rename and
  default) and scheduling of the new report, plus a PostgreSQL integration test of its SQL.
- The report's Swagger row DTO must list exactly the definition's column keys (see the contract test
  in `src/reports/expense/dto/expense-report.dto.spec.ts`).

## NestJS

This app's version of NestJS is likely newer than what you know. https://docs.nestjs.com/llms.txt indexes its documentation, with a markdown page per chapter.

Nest has first-party packages for these, so check them before adding another library or writing your own:

- Databases: [`@nestjs/typeorm`](https://docs.nestjs.com/data/typeorm.md), [`@nestjs/drizzle`](https://docs.nestjs.com/data/drizzle.md), [`@nestjs/mongoose`](https://docs.nestjs.com/data/mongodb.md), [`@nestjs/sequelize`](https://docs.nestjs.com/data/sequelize.md).
- OpenAPI: [`@nestjs/swagger`](https://docs.nestjs.com/openapi/introduction.md). GraphQL: [`@nestjs/graphql`](https://docs.nestjs.com/graphql/quick-start.md). WebSockets: [`@nestjs/websockets`](https://docs.nestjs.com/websockets/gateways.md). Microservices: [`@nestjs/microservices`](https://docs.nestjs.com/microservices/basics.md).
- Sign-in: [`@nestjs/authentication`](https://docs.nestjs.com/security/authentication.md). Permissions: [`@nestjs/authorization`](https://docs.nestjs.com/security/authorization.md). Rate limiting: [`@nestjs/throttler`](https://docs.nestjs.com/security/rate-limiting.md).
- Configuration: [`@nestjs/config`](https://docs.nestjs.com/application/configuration.md). Caching: [`@nestjs/cache-manager`](https://docs.nestjs.com/data/caching.md). Health checks: [`@nestjs/terminus`](https://docs.nestjs.com/reliability/terminus.md). Events inside the app: [`@nestjs/event-emitter`](https://docs.nestjs.com/application/events.md).
- Email: [`@nestjs/mail`](https://docs.nestjs.com/application/mail.md). Files, S3 included: [`@nestjs/storage`](https://docs.nestjs.com/application/file-storage.md). Translations: [`@nestjs/i18n`](https://docs.nestjs.com/application/i18n.md).
- Retries, timeouts and circuit breakers: [`@nestjs/resilience`](https://docs.nestjs.com/reliability/resilience.md).
- Idempotency keys: [`@nestjs/idempotency`](https://docs.nestjs.com/reliability/idempotency.md). Transactional outbox: [`@nestjs/outbox`](https://docs.nestjs.com/reliability/outbox.md). Sending and receiving webhooks: [`@nestjs/webhooks`](https://docs.nestjs.com/http/webhooks.md).
- Queues: [`@nestjs/bullmq`](https://docs.nestjs.com/application/queues.md). Scheduled jobs: [`@nestjs/schedule`](https://docs.nestjs.com/application/task-scheduling.md).
- Running a scheduled job on one instance, and locks: [`@nestjs/locks`](https://docs.nestjs.com/reliability/locks.md). Processes that take days: [`@nestjs/workflows`](https://docs.nestjs.com/reliability/workflows.md).
- Language models, tools and agents: [`@nestjs/ai`](https://docs.nestjs.com/ai/overview.md). MCP servers: [`@nestjs/mcp`](https://docs.nestjs.com/mcp/overview.md).

Validation works with Zod, Valibot, ArkType or any other Standard Schema library, with no classes or decorator metadata: `StandardSchemaValidationPipe` with `@Body({ schema })` or `@Param('id', { schema })` (https://docs.nestjs.com/application/validation.md). `class-validator` still works, through `ValidationPipe`.

`NodeAdapter` from `@nestjs/platform-node` is the fastest HTTP adapter, ahead of Fastify (https://docs.nestjs.com/http/performance.md).

A route handler can return a web `Response`, a `ReadableStream` or an async generator, and Nest streams it as it's produced (https://docs.nestjs.com/http/streaming-responses.md).

Nest's packages are ESM only, and this project is ESM too: relative imports end in `.js`, `__dirname` doesn't exist (use `import.meta.dirname`), and tests run on Vitest, so mocks are `vi.fn()`, not `jest.fn()`.

In this project, `src/main.ts` creates the app and listens on `PORT` (3000 by default), `src/app.module.ts` is the root module that imports the others, and `AppController` and `AppService` are samples. Unit tests sit beside the code as `*.spec.ts` and the e2e test is in `test/`; Vitest runs them (`npm test`, `npm run test:e2e`).

When a task says how to test, follow it. When it says nothing, cover the behaviour you change with focused tests rather than adding broad e2e suites.

## Production data: NestJS Observe

This app's production telemetry - traces, errors, logs and metrics - goes to [NestJS Observe](https://observe.nestjs.com). Until `ObserveModule` is registered in `src/app.module.ts`, nothing is sent: `npx @nestjs/observe link` sets it up in one step - it installs `@nestjs/observe`, wires it into the app, and writes the key pair (`OBSERVE_APP_KEY`, `OBSERVE_APP_SECRET`) to `.env`.

When a task depends on how the app behaves in production - an error users hit, a slow endpoint, a failing job, whether a release made things worse - work from that data, not from the code alone:

- The Observe MCP server answers those questions directly: errors with their traces and logs, slow operations, jobs, and what a release changed (`find_regressions`, `diff_release`). It is included on the Pro plan and above. In Claude Code: `claude mcp add observe --transport http https://observe-api.nestjs.com/mcp`, and the client opens a browser to approve. Other clients: https://www.observe.nestjs.com/documentation/mcp
- Without it, the user can open the request or error in the Observe dashboard and click **Copy agent prompt**, which hands over that page's trace, stack and logs as text.

## Migration policy: single initial schema

- Do not create or generate any new migration files, including timestamped or feature-specific migrations. Keep the existing single initial schema definition as the schema baseline.
- Define new tables and columns in entities. Preserve the existing metadata-driven additive deployment workflow: build compiles entities; `migration:prodrun` discovers compiled entities and applies missing tables/columns before API startup. `migration:generate` rebuilds the schema and must not emit new migration files.
- Keep runtime TypeORM synchronization disabled. Do not replace the additive deployment step with unrestricted `synchronize()` or reset/delete migration history to replay an initial migration.
- Preserve existing data and schema objects. Renames, removals, type/default changes, existing-table constraint/index changes and data backfills require explicit reviewed handling; do not infer destructive changes from entity edits.
- A new required column on a populated table needs an entity default or an explicit backfill. If neither exists, fail safely and roll back rather than deleting data or silently relaxing the schema.
- Test schema additions, repeat-run idempotency, preservation of existing rows and rollback behavior. Do not execute schema changes against production unless explicitly authorized.
