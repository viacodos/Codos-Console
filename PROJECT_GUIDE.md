# Via Codos • Developer handbook

Start here if you want to make changes yourself. This guide describes the checkout on 22 December 2026. The [file index](FILE_INDEX.md) covers source, settings, tests, migrations, assets and local reference projects. Open the index in VS Code with **Ctrl+P**, then press **Ctrl+Shift+V** for a clickable preview. Use **Ctrl+F** to find a file, function or route.

## Where to start

| You want to change | Open first | Follow next |
|---|---|---|
| Homepage | [Landing page](src/app/page.tsx) | HeroSection, ServicesSection or PricingSection |
| Customer logo, sidebar or tabs | [Console](src/components/InteractiveConsoleDashboard.tsx) | AccountMenu, ServiceBalances or the chosen workspace |
| Call Colleague dashboard | [AdminPortal](src/components/call-colleague/AdminPortal.tsx) | The rendered feature and its shared [state](src/components/call-colleague/CallColleagueContext.tsx) |
| Agent Brain fields | [AgentSettingsView](src/components/call-colleague/AgentSettingsView.tsx) | [Types](src/components/call-colleague/types.ts), save handler and [backend](backend/app/api/v1/call_colleague.py) |
| Bookings | [BookingsManager](src/components/call-colleague/BookingsManager.tsx) | [Appointment API](backend/app/api/v1/voice_appointments.py) and [booking tools](backend/app/services/booking_tools.py) |
| Call duration or minute deductions | [Voice usage](backend/app/services/voice_usage.py) | [Voice tests](backend/tests/test_voice.py) |
| Business admin sidebar or tabs | [Navigation](src/app/secured/%5Bsegment%5D/admin/%5B%5B...section%5D%5D/navigation.ts) | [Operations](src/app/secured/%5Bsegment%5D/admin/%5B%5B...section%5D%5D/Operations.tsx) and [styles](src/app/secured/%5Bsegment%5D/admin/%5B%5B...section%5D%5D/operations.css) |
| Business admin login | [Admin sessions](backend/app/core/operations.py) | AdminLogin in Operations.tsx and [enrollment notes](backend/OPERATIONS.md) |
| SkyBeak chat | [Workspace](src/components/SkyBeakAiWorkspace.tsx) | [Client](src/lib/skybeakApi.ts), [API](backend/app/api/v1/skybeak.py), [engine](backend/app/services/model_engine.py) |
| API catalog and customer requests | [Catalog](src/app/apis/page.tsx) | [Listings](backend/app/api/marketplace.py) and [gateway](backend/app/api/gateway.py) |
| Email product | [ThumbsUp guide](thumbsup-api/README.md) | [Separate API](thumbsup-api/app/main.py) |

## How a request travels

```text
Browser /console#voice
  src/app/layout.tsx                         shared theme and providers
    src/app/console/page.tsx                 customer sign-in gate
      InteractiveConsoleDashboard.tsx        reads #voice
        CallColleagueWorkspace.tsx           mounts the voice provider
          AdminPortal.tsx                    toolbar and selected tab
            CallColleagueContext.tsx          React state and actions
              hooks.ts                       ccAuthFetch sends HTTP
                 |
                 v
backend/app/main.py                          mounts routers under /api/v1
  api/v1/call_colleague.py                   agent routes and voice subrouters
    api/v1/voice_common.py                   ownership and response mapping
    models/call_colleague.py                 SQLAlchemy objects in PostgreSQL
    services/vapi_service.py                 external assistant updates
```

A **component** is a function that describes part of the page. **Props** are inputs from its parent. **State** remembers changing values. **Context** shares state and actions across many components. A **route** maps a URL and HTTP method to code. A **schema** validates the data crossing that boundary. A **model** describes stored records. A **migration** changes the database itself.

A URL like `/console#voice` loads the console page. The browser handles the hash. A path like `/apis/[slug]` uses a dynamic folder for one product. The admin folder `[[...section]]` handles the dashboard and its named sections. In TypeScript, `@/` points into `src/`. In Python, `from app.services...` depends on which service directory you started in.

## Three exercises for hand coding

### 1. Change a label safely

Open [CallHistory.tsx](src/components/call-colleague/CallHistory.tsx) and search for `ViewAllButton`. To rename only the calls action, change its label at the call site.

```tsx
<ViewAllButton label="Explore calls" count={callLogs.length} onClick={onViewAll} />
```

For a change to both calls and bookings, open [ViewAllButton.tsx](src/components/call-colleague/ViewAllButton.tsx). Follow `onViewAll` back to the parent with **Shift+F12**. Test zero and nonzero counts, click the action, then check both themes. No database change is needed.

### 2. Trace a saved setting without making a live call

1. In AdminPortal.tsx find `toggleAgentActive`. Follow its implementation in CallColleagueContext.tsx.
2. Follow `pushTenantUpdates` and `syncAgent`. The interface sends a partial update such as `{"agentActive":false}`.
3. In [call_colleague.py](backend/app/api/v1/call_colleague.py) find `@router.patch("/agents/{agent_id}")`. Check ownership, field assignment, commit and provider synchronization in order.
4. In [voice_common.py](backend/app/api/v1/voice_common.py) find `_serialize_tenant`. Compare Python's `agent_active` with the browser's `agentActive`.
5. Look at `vapiSynced` in the response. The database may save before the provider update finishes. Check the two retry paths before changing error behavior.

For a new **persisted** field, cover the form, TypeScript contract, request validation, database column and migration, response mapping, and reload test. Only change the provider payload if the assistant needs that setting. Use a test agent because pausing a live agent changes phone routing.

### 3. Trace money and service units

Start at [Operations.tsx](src/app/secured/%5Bsegment%5D/admin/%5B%5B...section%5D%5D/Operations.tsx). Search for `entries/preview` and then `entries`. Follow them into [operations.py](backend/app/api/v1/operations.py). The preview calculates the proposed balance. The write checks permissions and records an event along with the allocation. Read [migration 013](backend/migrations/013_operations.sql) for ledger constraints.

For a hypothetical $45 purchase of 500 minutes, `cents` is 4500 and `units` is 500. A promotional grant can have units and zero cash. The revenue chart reads manually recognized `earned` entries. Never add paid top-ups to earned amounts a second time.

The customer display reads [my_balances](backend/app/api/v1/users.py) from [ServiceBalances.tsx](src/components/ServiceBalances.tsx). Voice minutes are shared across agents. SkyBeak subtracts successful usage after the allocation cutoff. Marketplace balances are stored in cents. [Prepaid checks](backend/app/services/prepaid.py) depend on configuration. Use the isolated tests for financial changes.

## Running and checking changes on Windows

Use separate PowerShell terminals. Start in the project root with dependencies and the development database already configured.

```powershell
# Terminal 1, frontend
npm.cmd run dev
```

```powershell
# Terminal 2, main API
Set-Location backend
python -m uvicorn app.main:app --reload
```

Open the website at [localhost:3000](http://localhost:3000) and inspect the running API at [localhost:8000/docs](http://localhost:8000/docs). The main API reads settings relative to its working directory. Startup can initialize tables and seed data. Confirm you are using a development database. Keep passwords, MFA keys and provider secrets out of code and screenshots.

```powershell
# Terminal 3, run from the root
git status --short
npm.cmd test
node_modules\.bin\tsc.cmd --noEmit --pretty false
node_modules\.bin\eslint.cmd src/components/call-colleague/ViewAllButton.tsx
git diff -- src/components/call-colleague/ViewAllButton.tsx
```

For Python checks from `backend`, use `python -m pytest tests/test_service_balances.py -q` or `python tests/run_voice_postgres.py` for the disposable PostgreSQL suite. The latter needs local PostgreSQL binaries. Review [Call Colleague setup](backend/CALL_COLLEAGUE.md) before running integrations. ThumbsUp has independent dependencies and tests.

### Debugging checklist

- **Ctrl+P** opens a file. **Ctrl+Shift+F** searches an exact label, endpoint or identifier. **F12** follows a definition. **Shift+F12** lists references. **Ctrl+G** jumps to a line in the index.
- In browser DevTools, choose Network, filter Fetch/XHR, and reproduce the issue once. Compare request URL, method, payload, status and response. Do not copy authentication headers into a bug report.
- No request often indicates a UI handler or local validation issue. For 401 check the session. For 403 check role, ownership and permissions. For 422 compare the payload with the endpoint schema. For 500 read the backend traceback.
- Change one layer at a time. Test success, empty data and errors. Refresh to distinguish local state from persisted data. Review your own changes with Git before committing.

## Files to recognize before editing

- `src/app/admin` is retired. Its layout returns a 404. The active secured admin uses the dynamic route in the table above. The earlier backend `api/v1/admin.py` is not the mounted operations router.
- Root `.env`, `backend/.env` and the reference webhook's `.env` are separate. Use the corresponding example files for setting names. Browser-exposed variables are public.
- `docs` is a separate local repository. Its Node webhook and scripts are reference material for the main console. Some scripts can touch external services. The file index describes local files that may be absent in another clone.
- `node_modules` contains installed third-party packages. `.next` contains generated Next.js output. `.git` contains Git history and metadata. `__pycache__` and `.pytest_cache` contain Python caches. These trees are summarized rather than indexed internally.
- For folder descriptions, individual files and symbols, continue to the [file index](FILE_INDEX.md).
