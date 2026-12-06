# WorkSuite AI Studio: introduction

This app follows the **WorkSuite global introduction**:
https://github.com/Livezen-Technologies/Worksuite-UI/blob/main/INTRODUCTION.md
(UI kit, theme, layout, billing card, components, one OneAuth login, launcher from Cloud Admin, Store + Finance
payments, language, accessibility, versioning, test gate, dev server).
Read it first. This file only adds what is specific to this app.

- **What it is:** the AI platform console (Ollama nodes, storage, models, SinLama training, the Sinhala engine, chat
  and speech, the `/api/v1` gateway, administration) for WorkSuite staff, i.e. AI Studio admins. Customers with
  `portal.use` use the same frame as their console (My Workspace: allocations, datasets, training jobs).
- **Stack:** React 19 + Vite (`frontend/`, built into the committed `public/app`) + `@worksuite/react` 0.3.0;
  CodeIgniter 4 JSON API (`app/`); Tauri node app (`node-app/`); MCP server (`mcp-server/`)
- **WorkSuite UI version:** 0.3.0 (vendored in `frontend/vendor/worksuite-ui/`)
- **Area badge:** Admin (staff), Console (customers)   **Settings page:** `/settings` (`settings.view`; others
  `/account`)   **Billing card source:** none (staff console; the customer area has no plan or subscription API)
- **Sign-in:** target OneAuth only (roadmap `SSO-ONEAUTH`). Today: app-owned `/login` (password, TOTP, passkeys) plus
  OneAuth for customers (`AISTUDIO_ONEAUTH_CUSTOMERS`, WorkSuite ID) and WorkSuite Cloud OIDC for staff
  (`WSC_SSO_POLICY`). Customer client TBD (inventory), staff/admin client TBD (inventory); SPA with the app's own JWT
  (refresh in an HttpOnly cookie); emergency admin path: `WSC_SSO_BREAKGLASS` / `AISTUDIO_ONEAUTH_BREAKGLASS` emails keep
  password sign-in under `oneauth_required`.
- **Launcher:** managed in Cloud Admin; this app only displays it (staff: WorkSuite Account staff feed; customers: the
  temporary five-tile list in `frontend/src/layout/customerFallback.ts` until OneAuth accepts app tokens on `me/apps`)
- **Plans and payments:** Store module none, Finance product none, events: none
- **Version / changelog / roadmap:** `release.config.json` (version in `VERSION`), `CHANGELOG.md` (history up to
  1.50.0 in `docs/CHANGELOG-history.md`, read by the blog too), `roadmap.yaml` → `docs/roadmap.md`
- **Test gate:** `node tools/wsrel/wsrel.mjs gate` (checks: unit, integration, build, e2e, lint, typecheck, standards,
  deps_audit, secret_scan; optional api PHPUnit)
- **Run locally:** `cd frontend && npm install && npm run dev:local` (API on 127.0.0.1:8930), backend per
  `docs/development.md`
- **Dev copy:** `https://aistudio.worksuitecloud.cc` (TBD (inventory): not confirmed to exist)
- **Deploy:** from `main`, after a passed gate: commit the `public/app` build (CI checks it matches `frontend/`), then
  `docs/runbook.md`
- **App-specific rules:** the committed `public/app` must match the source (CI). The e2e port is 4391 (shared dev
  server).
