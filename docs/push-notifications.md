# Reporting notifications

Reporting uses the HRMS notification inbox and Firebase device registry, so the same signed-in application receives HRMS and REPORTING notifications. Do not create another Firebase project or copy a service-account key into reporting. The existing frontend Firebase setup needs no additional values.

## Configuration

Reporting `.env.example`, `.env.production.example` and `.env.production` define:

- `REPORTING_PUSH_ENABLED=true` to enable the optional integration.
- `HRMS_NOTIFICATIONS_BASE_URL=https://api-hrms.quickwage.in` (origin only).
- `HRMS_NOTIFICATION_SERVICE_TOKEN`: a random server-only printable ASCII secret, 32–72 characters.

In HRMS `.env.firebase.example` / deployment environment set:

- `REPORTING_NOTIFICATIONS_ENABLED=true`.
- `REPORTING_NOTIFICATION_TOKEN_HASH`: bcrypt hash of that same reporting secret.
- Existing Firebase settings: `FIREBASE_PUSH_ENABLED=true`, `FIREBASE_PROJECT_ID` and `GOOGLE_APPLICATION_CREDENTIALS` pointing to the Admin credential file (or workload identity through Application Default Credentials).

Use a password manager to generate the service secret. Hash it in the HRMS application directory, with the raw secret temporarily supplied as `HRMS_NOTIFICATION_SERVICE_TOKEN` in your shell environment:

```sh
node -e 'require("bcrypt").hash(process.env.HRMS_NOTIFICATION_SERVICE_TOKEN, 10).then(console.log)'
```

Store raw secret only in reporting's secret store; store its hash in HRMS. Never put either in VITE variables or browser requests. All enable flags default to false. No reporting database migration is required. Deploy the HRMS receiver before enabling reporting.

## APIs and utility

New HRMS internal endpoint: `POST /internal/notifications/reporting`, authenticated by `x-reporting-notification-token`. Body: `{company_id,user_id,title?,body?,action_link?}`. The receiver fixes module to `REPORTING`, verifies active company membership and persists the inbox item before attempting push. It returns `notification_id`, `status`, `sent`, and `failed` in the normal HRMS response envelope. A disabled Firebase provider or unregistered browser still receives an inbox item.

Reporting's existing `GET /reports/sample`, `POST /reports/generate`, and `GET /reports/stream` accept the existing HRMS bearer token for optional notification identity. Reporting resolves user/company via HRMS `GET /core-hr/employees/user/profile`; recipients supplied in request bodies are ignored. Anonymous or invalid-identity requests retain their existing report behavior but send no notification. This integration does not add dataset authorization to these existing demo endpoints.

`ReportingNotificationsService.sendPushNotification(recipient, message)` is available to trusted server jobs; inject it through `ReportingNotificationsModule`. `reportReady(recipient)` sends the generic completion message. Do not include report contents, payroll values or download URLs in push payloads. The `/admin/reports` action opens the existing application route; generated buffers are not stored or made downloadable by this utility.

Report failures and cancelled streams do not notify. Notification failures do not fail report generation. Delivery is single-attempt with a five-second timeout; do not blindly retry an ambiguous failure, since the inbox entry may already exist. `accepted` confirms the inbox response, while `push_status` describes provider delivery separately. No live Firebase delivery was tested without deployment credentials.
