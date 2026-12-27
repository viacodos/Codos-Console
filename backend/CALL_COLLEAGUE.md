# Call Colleague operations

## Local verification

- At the repository root run `npm test`, `npx tsc --noEmit --incremental false` and `npx eslint src/components/call-colleague --quiet`.
- From `backend` run `python -m unittest discover -s tests`. The disposable database test skips by default.
- On Windows run `python tests/run_voice_postgres.py` from `backend` for the full suite. Set `PG_BIN` if PostgreSQL is installed outside the PostgreSQL 18 default. The runner creates and stops a separate loopback cluster. Never set `CC_DISPOSABLE_DB` on a shared database.

## Staging checklist

1. Back up the database. Confirm the current Call Colleague schema through migration 007. Apply SQL migrations 008 through 011 in order before deploying this revision. Verify UTC backfill for local timestamps and review rows with unknown timezones.
2. Compare stored tenant balances with recharge records. Correct missing records before enabling shared allowances. A recharge belongs to the owner of the purchased agent. Its unused minutes expire after 90 days. Account balance calculations replay historical usage using the current plan. Review historical plan changes before enabling paid traffic.
3. Install `backend/requirements.txt`. Set `CC_ENVIRONMENT=staging`, HTTPS `APP_PUBLIC_URL`, `FRONTEND_URL` and trusted proxy settings. Disable development overrides. Local capture of transcripts and recording links defaults to off. Set CC_ARTIFACT_RETENTION_DAYS only after approving retention. CC_RECORDING_ENABLED also requires consent and a positive retention period. Configure provider-side deletion separately. Set Vapi, Twilio Verify, SMS and Google OAuth credentials in the deployment secret store.
4. Use Polar test products and sandbox credentials. Configure all nine distinct product IDs in `CC_POLAR_PRODUCTS` as documented in `.env.example`. Set `CC_POLAR_TOKEN` and `CC_POLAR_WEBHOOK_SECRET`. Subscribe `/api/v1/webhooks/call-colleague/polar` to subscription.active, subscription.updated, subscription.canceled, subscription.uncanceled, subscription.revoked, subscription.past_due and order.paid. After signed activation return to the saved setup to deploy.
5. Configure Vapi to use `/api/v1/webhooks/call-colleague` with the configured secret. Confirm the inbound phone route requests the assistant dynamically. A static route can skip credit enforcement. Verify the deployed Google OAuth redirect URI matches the registration.
6. Start the FastAPI server and run `python -m app.voice_worker` from `backend` as a supervised service. It sends consented booking notifications and checks calls and linked future appointments every 15 minutes. Use isolated test numbers.
7. Check `GET /api/v1/agents/{id}/status` with an authenticated customer account. Verify ownership isolation, duplicate checkout notifications, a real inbound test call, transfer, booking, calendar update, SMS, outbound dispatch, missed call, quota exhaustion and recharge. Test cancellation at period end.

## Recovery and launch gates

- Inspect `cc_sync_jobs` for attempts reaching five. Fix the external cause, then reset only the affected row to zero attempts and current UTC due time. Check `confirmation_state` and `reminder_state` for review. Verify Twilio records before retrying uncertain submissions.
- For interrupted provisioning inspect `cc_provision_operations`. Reuse the same setup for a known failed phone binding. When creating, purchasing or binding remains outstanding, reconcile the provider resource before retrying. Never assume a timed-out purchase failed.
- Keep production disabled until provider sandbox verification, approved consent and retention policies, migrated balance reconciliation, alert routing and a 48-hour internal pilot are complete.
- Roll back by pausing new checkout and provisioning, stopping the worker and reverting the frontend and API together. Keep additive tables and archived records. Reconcile provider events and purchases before reopening. Restore backups into an isolated database first.
