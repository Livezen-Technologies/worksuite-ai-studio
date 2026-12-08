# Changelog — WorkSuite AI Studio

All notable changes are documented here ([Keep a Changelog](https://keepachangelog.com/en/1.1.0/), managed with
`wsrel`). Releases up to 1.50.0, with their titles and full notes, are in
[docs/CHANGELOG-history.md](docs/CHANGELOG-history.md); the public blog reads both files.

## [Unreleased]

### Added

- Required `security` check: PHPUnit security suite (`tests/security/` plus the existing auth, SSO, token and gateway tests).

### Security

- Sign-in return targets (`from`, customer `next`) now refuse control characters and spaces: a tab or newline let `/<TAB>/evil.example` leave the site.

## [1.51.0] — 2026-12-06

### Changed

- The signed-in frame is WorkSuite UI 0.3.0 `AppShell` (`@worksuite/react`, vendored in `frontend/vendor/worksuite-ui/`)
  instead of `@worksuite/admin-shell` 0.1.12: the dark bar, rail and section menu, **Settings** (`/settings`, for
  `settings.view`) and Help at the rail foot, the kit's launcher, bell, theme and account menu. Admin badge for staff,
  Console for customers (My Workspace). No billing card: AI Studio has no plan or subscription API.
- Launcher: managed in Cloud Admin, AI Studio defines no tiles. Staff read the WorkSuite Account staff feed. Customers
  would read `me/apps` with their OneAuth token (at+jwt resolved by worksuite-cloud #201), but AI Studio keeps no
  OneAuth token, so their launcher shows only AI Studio and the "WorkSuite apps unavailable" state.
- The theme is stored under the kit's `ws-theme` key (the old `aistudio.theme` is still read).

### Added

- WorkSuite release standard: `release.config.json`, `wsrel` 1.1.0 (`tools/wsrel/wsrel.mjs`), `roadmap.yaml` →
  `docs/roadmap.md`, `releases/`, `scripts/check-standards.mjs`, `INTRODUCTION.md`.
- Test gate: shell, launcher and navigation unit tests, an integration journey against a fake API, Playwright journeys
  with axe WCAG 2.2 AA (light, dark, RTL; phone, tablet, desktop), and an ESLint config for the frontend.

### Removed

- `@worksuite/admin-shell` and AI Studio's own launcher reader and bell wiring.

## [1.50.0] — 2026-12-06

### Changed

- The sidebar footer (admin-shell 0.1.12): Settings at the foot of the rail. Full notes in docs/CHANGELOG-history.md.
