# WorkSuite AI Studio: introduction

This app follows the **WorkSuite global introduction**:
https://github.com/Livezen-Technologies/Worksuite-UI/blob/main/INTRODUCTION.md
(UI kit, theme, layout, billing card, components, one OneAuth login, launcher from Cloud Admin, Store + Finance
payments, language, accessibility, versioning, test gate, dev server).
Read it first. This file only adds what is specific to this app.

- **What it is:** the AI platform console (Ollama nodes, storage, models, SinLama training, the Sinhala engine, chat
  and speech, the `/api/v1` gateway, administration) for WorkSuite staff, i.e. AI Studio admins. Customers with
  `portal.use` use the same frame as their console (My Workspace: allocations, datasets, training jobs).
- **Stack:** React 19 + Vite (`frontend/`, built into the committed `public/app`) + `@worksuite/admin-shell` 0.1.12;
  CodeIgniter 4 JSON API (`app/`); Tauri node app (`node-app/`); MCP server (`mcp-server/`)
- **WorkSuite UI version:** admin-shell 0.1.12 (`frontend/vendor/`); the WorkSuite UI 0.3.0 move is a separate PR
- **Area badge:** Admin (staff), Console (customers)   **Settings page:** `/settings` (`settings.view`; others
  `/account`)   **Billing card source:** none (staff console; the customer area has no plan or subscription API)
- **Sign-in:** OneAuth beside the app-owned `/login` (roadmap `SSO-ONEAUTH`, in progress). Staff: WorkSuite Cloud
  OIDC, staff client `staff-aistudio`, switch `WSC_SSO_POLICY` (default `oneauth_optional`); customers: "Continue with
  WorkSuite ID", client `customer-aistudio`, switch `AISTUDIO_ONEAUTH_CUSTOMERS` (default `local`). Values `local` |
  `oneauth_optional` | `oneauth_preferred` | `oneauth_required`; under `required` password/passkey sign-in is refused
  for every account of that kind and `/login` hides the password form. Customers link with proof (password + TOTP, or
  a mailed link), never by email alone; staff link by verified email + `wsc_staff` (plan §2.8). Session: the app's own
  JWTs only in HttpOnly cookies (`aistudio_access` Path=/api SameSite=Lax, `aistudio_refresh` Path=/api/auth
  SameSite=Strict, Secure in production); none in localStorage/sessionStorage; cookie writes need `X-AIStudio-Web: 1`.
  With `WSC_OIDC_RESOURCE` set, authorize and token requests send `resource` and the OneAuth access token must be an
  RFC 9068 `at+jwt` (typ, iss, aud = resource, exp, client_id checked against the JWKS); it is kept server-side only.
  **Emergency admin path (the only one):** `WSC_SSO_BREAKGLASS` staff emails keep password (+2FA) sign-in under
  `oneauth_required`; empty (off) by default, set in the server env by the operator, every use in the audit log
  (`wsc break-glass local sign-in`). `AISTUDIO_ONEAUTH_BREAKGLASS` is retired (ignored).
- **Launcher:** managed in Cloud Admin, no hard-coded tiles: `GET /api/launcher/apps` forwards the person's server-side
  at+jwt to `{WSC_ACCOUNT_URL}/api/v1/me/apps`; no token (password or break-glass session) or any error: only AI Studio
  and "WorkSuite apps unavailable"
- **Plans and payments:** Store module none, Finance product none, events: none
- **Version / changelog / roadmap:** `release.config.json` (version in `VERSION`), `CHANGELOG.md` (read by the blog too), `roadmap.yaml` → `docs/roadmap.md`
- **Test gate:** `node tools/wsrel/wsrel.mjs gate` (checks: unit, integration, build, e2e, lint, typecheck, standards,
  deps_audit, secret_scan, security; optional api PHPUnit)
- **Security tests** (required check `security`): `vendor/bin/phpunit --no-coverage --testsuite Security` (after
  `composer install`; creates `writable/*`). Runs `tests/security/` plus the access-control, password, gateway assertion,
  API key/token, session, customer SSO, gateway, TOTP, WorkSuite SSO, JWT and URL-guard tests. Covered: route-table walk
  (every `api/` route carries `jwt` or `apikey` unless public) and a live call of every guarded route without credentials
  (401) and with forged tokens (alg none, wrong/dev-default secret, garbage), token tamper / expiry / type confusion
  (refresh, MFA step and OneAuth flow tokens never open the API), PKCE S256 + random state/nonce, sign-in return targets
  (`//evil`, `/\evil`, tab/newline, CRLF), job file names (traversal), no request input in SQL, CORS closed, security
  headers + HSTS in the nginx config, HttpOnly/SameSite/Secure cookies, production JWT secret, break-glass off.
  Public routes: `api/ping`, `api/nodes/enrol` (one-time token), `api/training/*` (job token), `api/agent/*` (agent
  token), `api/auth/login|refresh|mfa*|passkey*`, `api/auth/wsc/*` (OneAuth flows), `api/v1/oauth/token`.
  Known gap (skipped with `SECURITY:`): the 1 h access token is kept in localStorage.
- **Run locally:** `cd frontend && npm install && npm run dev:local` (API on 127.0.0.1:8930), backend per
  `docs/development.md`
- **Dev copy:** `https://aistudio.worksuitecloud.cc` (TBD (inventory): not confirmed to exist)
- **Deploy:** from `main`, after a passed gate: commit the `public/app` build (CI checks it matches `frontend/`), then
  `docs/runbook.md`
- **App-specific rules:** the committed `public/app` must match the source (CI). The e2e port is 4391 (shared dev
  server).
