# Standalone reporting notifications

Reporting uses Firebase Admin directly and keeps its device registry and notification inbox in its own PostgreSQL database. It makes no calls to HRMS and requires no HRMS URL or reporting-to-HRMS service credential. It can use the same Firebase project as the application, or a separate Firebase project when operated separately.

## Server setup

Configure reporting's `.env.production` or secret store:

```env
FIREBASE_PUSH_ENABLED=true
FIREBASE_PROJECT_ID=your-project-id
GOOGLE_APPLICATION_CREDENTIALS=/run/secrets/firebase-service-account.json
NOTIFICATIONS_JWT_SECRET=your-local-token-signing-secret-at-least-32-characters
```

Mount the Firebase service-account JSON at that path, or use Google Application Default Credentials through workload identity instead. Never put server credentials in VITE configuration. Node 24.12+ is required by Firebase's transitive dependencies.

`NOTIFICATIONS_JWT_SECRET` is the HS256 key used by your application's authentication issuer. Tokens must include `user_id` (UUID) and `exp`. Reporting verifies tokens locally, then resolves company membership from its own `user` table. Inactive, suspended, disabled and soft-deleted users cannot manage devices. No HRMS API or HRMS process is required. For compatibility with existing application tokens, use their issuer's signing secret; a standalone deployment may use its own issuer and secret. This feature does not introduce a login/password issuer or copy users from another database: reporting must have its own corresponding user and company records.

## Database preparation

The existing reporting schema must include its user and inbox entities. `reporting_push_devices` is the new device entity. Production should use `DB_SYNCHRONIZE=false`. No migration file was hand-written or production migration executed.

After building, run `npm run migration:prodrun` to apply additive changes from the single initial schema configuration. `npm run start:prod` runs it automatically before the API starts. No new migration files are generated. See the deployment policy below.

## Authenticated APIs

Send `Authorization: Bearer <locally-issued-user-token>` to reporting's own base URL:

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/me/notification-devices/status` | Read Firebase configuration availability (not a live provider test). |
| POST | `/api/me/notification-devices` | Register `{device_id,token,platform,label?}`; device_id is a browser-generated UUID. |
| GET | `/api/me/notification-devices?page=1&limit=20` | Read device metadata without FCM tokens. |
| DELETE | `/api/me/notification-devices/{device_id}` | Revoke the current user's device; returns 204. |
| GET | `/api/me/notifications?page=1&limit=20` | Read reporting's own paginated inbox. |
| PATCH | `/api/me/notifications/{notification_id}/read` | Mark the current user's reporting notification read; returns 204. |

Request bodies never specify a company or user for these self-service APIs. A token can belong to only one registered user at a time within reporting. Registrations are serialized, capped at 20 devices/user and repeat safely. Device listing never exposes FCM tokens. Revoke registration on logout and refresh it when the browser token changes. Registries in separately deployed services must each receive registration/revocation calls; registering only in HRMS will not register the browser here.

## Frontend setup

Use the Firebase web configuration and public VAPID key for the same Firebase project as reporting. The existing frontend worker understands reporting's data payload (`company_id`, `user_id`, `notification_id`, `title`, `body`, `module`, `action_link`). Register its FCM token with reporting's POST endpoint above, using the current user's token. Point the notification client at reporting for standalone mode; in a combined application register/revoke with both independent services and read each inbox. This backend change does not change frontend routing or automatically register HRMS devices in reporting.

## Utility and events

Inject `ReportingNotificationsService` from `ReportingNotificationsModule` and call `sendPushNotification({company_id,user_id}, {title,body?,action_link?})` from trusted backend code. The sender checks active local company membership, stores module REPORTING in its local inbox, then sends a data-only Firebase multicast. No public arbitrary-recipient send endpoint is exposed.

Existing `GET /reports/sample`, `POST /reports/generate` and `GET /reports/stream` resolve optional bearer identity locally and notify after successful generation. Anonymous requests do not notify; body-supplied recipients are ignored. These existing demo report endpoints retain their prior dataset authorization behavior.

Delivery status is `disabled`, `no_devices`, `sent`, `partial`, or `failed`. Inbox records remain available when push is disabled or fails. Invalid device tokens are pruned; transient failures are retained. Delivery is single-attempt and not exactly-once. Failed report generation and cancelled streams do not notify. The generic completion notification opens `/admin/reports`; buffers are not stored by this utility, and no sensitive report contents or download URLs go into push messages.

Tests use mocked Firebase and isolated PostgreSQL schemas. Actual Firebase delivery requires deployment credentials and a registered browser.

## Deployment schema policy

Only the initial schema definition is used. `npm run build` compiles entities; it does not connect to a database. `npm run migration:prodrun` discovers every built entity through `dist/config/initial-schema.js` and adds missing tables/columns in a locked transaction. `npm run start:prod` runs that step before starting the API. Custom pipelines that launch `node dist/main.js` directly must run `npm run migration:prodrun` first.

`migration:generate` only rebuilds the compiled schema. No new timestamped migration file is generated. Runtime TypeORM synchronization is disabled. The deployment step never drops/renames columns, changes existing types/defaults, or deletes old data. A new non-null column on a populated table requires an entity default or an explicit backfill; otherwise deployment fails and rolls back. Existing-table constraint/index changes and data migrations need explicit reviewed handling; they are not inferred from entity edits. New tables receive their metadata indexes and foreign keys after all tables exist. Database credentials need DDL permissions for this deployment step.
