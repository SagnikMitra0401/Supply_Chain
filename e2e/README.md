# End-to-end browser tests

Playwright click tests that drive the real frontend against the real API and a real
MongoDB database. They exist to prove that the frontend and backend changes work
_together_, which unit tests cannot show.

## What is tested

`tests/workspace.spec.js` covers the Phase 1 exit criteria that are observable in a
browser:

- a signed-out visitor never reaches the workspace
- a wrong password is rejected
- sign-in renders the map-first workspace, the legend, the session bar and the
  honest "updates are not pushed" fetch state
- a shipment can be created from the map and appears in the list and detail panel
- a duplicate reference in the same mode is rejected with a visible error
- the live mode default hides simulation rows, and choosing simulation reveals them
- status filters add and remove rows, and clearing filters restores them
- a guarded status transition updates the detail panel
- analytics charts render with their aggregation pipeline names
- sign-out returns to the sign-in screen

`tests/visual.spec.js` writes screenshots to `screenshots/` for human review. It is
not an assertion of visual correctness and is not part of the pass/fail gate.

`tests/exception.spec.js` covers the exception surface: a shipment driven into the
`exception` status shows the panel, can be acknowledged and then resolved with a required
reason, a shipment without an exception record shows no panel, and a resolved exception
offers no second resolve control.

## Prerequisites

1. A MongoDB URI that behaves like a replica set. Use the Atlas cluster already in
   `backend/.env` — no Docker is needed — or else `docker compose up -d`. The tests run
   against a database whose name ends in `_test`, derived from that URI.
2. The API and the frontend running. The frontend dev server proxies `/api` and
   `/ready` to `http://127.0.0.1:4000`, so the browser stays same-origin.

## Run against a disposable database

Never point these tests at a database holding real data. Use a database whose name
ends in `_test`, seed one administrator into it, then start both servers. The commands
below derive `supply_chain_e2e_test` from the Atlas URI in `backend/.env`; they never
print the password.

```powershell
# 1. Seed an isolated Atlas database (PowerShell, from the repository root)
cd backend
$line = Get-Content .env | Where-Object { $_ -match '^MONGODB_URI=' }
$env:MONGODB_URI = ($line -replace '^MONGODB_URI=', '') -replace '/supply_chain\?', '/supply_chain_e2e_test?'
$env:SEED_ADMIN_EMAIL = 'e2e-admin@example.test'
$env:SEED_ADMIN_PASSWORD = 'e2e-test-password-123456'
$env:SEED_ORGANIZATION_NAME = 'E2E Logistics'
$env:ALLOW_SIMULATION = 'true'
npm run seed

# 2. Start the API against that same database (keep the MONGODB_URI set above)
$env:NODE_ENV = 'test'; $env:PORT = '4000'; $env:CLIENT_ORIGIN = 'http://localhost:5173'
node src/api.js

# 3. In another shell, start the frontend and wait until it proxies /health
npm --prefix frontend run dev

# 4. Run the click tests
cd e2e
npx playwright test --reporter=list
```

If `MONGODB_URI` does not contain `/supply_chain?`, adjust the string replacement so the
database name still ends in `_test`. Nothing else in the suite needs Docker.

The credentials above are throwaway values for a disposable test database. They are
not secrets and must not be reused anywhere real.

## Notes

- The sign-in rate limiter is per email and in memory, so a long session of repeated
  runs can legitimately return `429`. The tests detect that and skip with a reason
  instead of reporting a false failure. Restart the API to clear the limiter.
- Tests create their own shipments with unique references, so they do not depend on
  pre-existing data. They do assume the seeded administrator can sign in.
- The mode-filter test asserts the important rule from `AGENT_RULES.md` §5: a
  simulation shipment must never appear in a live-only view, including immediately
  after it is created.
