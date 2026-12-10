# Changelog — WorkSuite AI Studio

All notable changes are documented here ([Keep a Changelog](https://keepachangelog.com/en/1.1.0/), managed with
`wsrel`). Releases up to 1.50.0, with their titles and full notes, are in
[docs/CHANGELOG-history.md](docs/CHANGELOG-history.md); the public blog reads both files.

## [Unreleased]

## [1.51.0] — 2026-12-09

### Changed

- The web app's session is HttpOnly cookies only (roadmap SSO-ONEAUTH): the access JWT moved from localStorage to the `aistudio_access` cookie (Path=/api, SameSite=Lax, Secure in production) next to the refresh cookie. Requests from the web app send `X-AIStudio-Web: 1`; sign-in and refresh then answer without tokens in the body, and cookie-carried writes without the header are refused (CSRF). API clients (Bearer) are unchanged. Old `aistudio.access` copies are removed from browsers.
- One emergency admin path: `WSC_SSO_BREAKGLASS` (staff, off while empty, every use audited). Under `oneauth_required` never-linked staff and customer accounts no longer keep password sign-in; `AISTUDIO_ONEAUTH_BREAKGLASS` is retired (ignored, logged).
- `/login` under `WSC_SSO_POLICY=oneauth_required`: the password form sits behind "Emergency administrator sign-in" with an audit notice; no passkey button.
- Security: sign-in return targets reject control characters and spaces (a tab/newline open redirect).

### Added

- Release tooling on main: `tools/wsrel`, `release.config.json` (unit, integration, build, e2e, lint, typecheck, standards, deps_audit, secret_scan, security), `INTRODUCTION.md`, PHPUnit security suite. Taken without the WorkSuite UI 0.3.0 change.
