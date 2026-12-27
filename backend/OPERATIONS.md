# Via Codos operations console

## Staging setup

Use a staging copy with a backup. Apply schema migrations through 012, then run migrations/013_operations.sql as a complete PostgreSQL script with error stopping enabled. The operations tables use SQL migrations independently of ORM startup. Keep the application role separate from the migration owner and deny it UPDATE, DELETE and TRUNCATE on ops_events.

Use a stable DB_CREDENTIAL_ENCRYPTION_KEY shared by the backend and enrollment command. Configure ADMIN_EMAIL and ADMIN_PASSWORD securely for the initial administrator. Start the backend to initialize the existing password-based admin. From backend in a private terminal run

    python -m app.core.operations owner@example.com owner

Replace the example with that admin email. Add the printed key to a TOTP authenticator (six digits, 30 seconds) and store the recovery codes securely. Never run this command in build logs. Rerunning rotates credentials and revokes the user's sessions. Other supported permissions are finance, support and viewer. A staff member must already have an administrator account. Removing an ops_staff row revokes sessions. Retain an active owner.

Open /secured/zxcvbnm123/admin/login on the frontend. Change ADMIN_URL_SEGMENT on the Next.js server to change the segment. Keep the frontend and API same-site, preferably behind one HTTPS origin. Configure NEXT_PUBLIC_API_BASE_URL, exact CORS_ORIGINS, CC_ENVIRONMENT and trusted proxy settings. The development environment permits legacy administrator features and must never be deployed. Use a fresh authenticator code for reauthentication. Sessions expire after 30 idle minutes or eight hours. Verify again after five minutes before writes.

## Controlled rollout

- Start with OPS_WRITES=false, OPS_ENFORCE_TOKENS=false and OPS_MARKETPLACE_CENTS={}. Account status changes and notes are separately permissioned.
- Reconcile existing customer balances with usage logs, subscription periods and recharge records. Existing balances remain in place. No opening payments are inferred.
- OPS_WRITES=true enables manual financial entries and captures new signed Polar paid orders for mapped voice products. Events processed while disabled are not backfilled. Reconcile previously received orders separately. An order with an unsupported currency or missing total is flagged for review.
- Choose a customer, then a paid top-up to record a receipt and allocation together. Never record a second payment for the same sale. Marketplace units are cents. Voice packs last 90 days. Promotional units carry no cash. The invoice ID field links receipts to open invoices.
- Record earned amounts manually against original receipt IDs after validating service delivery. Record paid expenses and provider balance snapshots separately. Provider balances below USD 25 or older than seven days are flagged. All financial reporting is in USD. These estimates omit historical imports, unrecorded costs and automatic accruals. Refund entries record external refunds of unallocated, unrecognized payments only. They do not send money.
- OPS_ENFORCE_TOKENS=true enforces configured SkyBeak allowances. Unconfigured token accounts retain existing behavior. A response larger than the available allowance can still incur model cost before rejection.
- OPS_MARKETPLACE_CENTS maps product slugs to positive integer cents per successful request, for example {"lookup":2}. Set only after confirming customer pricing and client support for a unique Idempotency-Key per request. Products absent from this map retain existing behavior. Reconcile reserved requests without a matching settlement after ten minutes against upstream records. Do not replay upstream writes.
- Validate login, expiry, duplicate receipt protection, customer balance refresh, Polar sandbox callbacks, CSV export and provider statements before enabling production. Test restored backups and session revocation. To halt manual financial changes disable OPS_WRITES, preserve all ledger rows and reconcile any subsequent provider events before re-enabling.

## Current boundaries

Bootstrap the first owner with the CLI. Enrolled owners can invite additional staff in Settings, using a dedicated email address and a role (Viewer by default). The private activation link expires after 30 minutes. The recipient sets a password, confirms an authenticator code, and saves the recovery codes. Reissuing an invitation invalidates the previous link. Configure SMTP and the public frontend URL for email delivery, or copy the link from Settings. Manual voice extensions require an existing subscription without a Polar-managed period. SkyBeak plan changes do not grant tokens. Provider balances, earned amounts and expenses require manual entry. Automatic provider imports, accounting close, allocated refunds, settlement repair and historical backfill require separate reconciliation. Audit exports cover the displayed page.
