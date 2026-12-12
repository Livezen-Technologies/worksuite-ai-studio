# Changelog — WorkSuite AI Studio

All notable changes are documented here ([Keep a Changelog](https://keepachangelog.com/en/1.1.0/), managed with
`wsrel`). Releases up to 1.50.0, with their titles and full notes, are in
[docs/CHANGELOG-history.md](docs/CHANGELOG-history.md); the public blog reads both files.

## [Unreleased]

## [1.53.0] — 2026-12-12

### Changed

- The public pages (`/` for signed-out visitors, `/ai-model-training`, `/pricing`, `/company`, `/blog`) now use the shared WorkSuite site shell, the same as the CMS, POS and WorkSuite One sites. They have the shared `WorkSuiteHeader` (the catalogue Products mega menu with AI Studio marked `aria-current`, the launcher, the theme switch, Sign in and Get Started), the shared `WorkSuiteFooter` with one AI Studio column, and a call-to-action band. `/` opens with the shared `ProductHero` (catalogue entry `aistudio`), using the landing's own headline and lead. Its buttons are Get Started (portal sign-up, `from=aistudio`) and Request a Demo; signed-in visitors get Open the app and See plans. The existing sections (stats, control plane, Build and Run bentos, pricing, company, blog) are kept and now use kit tokens only (`bg-site-*`, `text-site-*`). They are full width on the kit's gutter, work in light and dark, and use logical (RTL-safe) spacing. Switzer is no longer loaded; the public pages use Inter, as the other sites do. The signed-in app, `/login` and every deep link are unchanged.
- WorkSuite UI 0.11.0 (Worksuite-UI `main` 928c552): `@worksuite/admin-shell`, `@worksuite/shell` and `@worksuite/brand` go from 0.7.9 to 0.11.0, and `@worksuite/site-shell` 0.11.0 is added (`dependencies`, `overrides`, the lock, `vendor/SHA256SUMS`).
- Hosts on the public pages come from the cloud domain. `vite.config.ts` passes the build's `NEXT_PUBLIC_CLOUD_DOMAIN` to the kit; without it the kit uses the page's `data-cloud-domain`, then its default. No WorkSuite host is hard-coded in `src/site`.

### Added

- `frontend/e2e/product-hero.spec.ts`: the kit's product-hero check (same file as on the other sites; it waits for the SPA's hero), at 375 / 768 / 1440 / 1920 px.
- `frontend/e2e/site.spec.ts`: each public page in light and dark on the shared shell with one h1, no sideways scroll, axe WCAG 2.1 AA and no page errors. Also checks that no WorkSuite link points outside the build's cloud domain, that AI Studio is current in the Products menu, the hero action links, and that `/login` still renders outside the site shell.

## [1.52.2] — 2026-12-12

### Fixed

- The site root shows WorkSuite AI Studio instead of the CodeIgniter welcome page when nginx sends `/` to PHP (as on worksuitecloud.cc dev). `/` now returns the React app's `public/app/index.html`, the product's landing page as `deploy/nginx-ollamahub.conf` serves it, and `/assets/<file>` serves the app's build files from `public/app/assets/`, which `index.html` loads from the root. If the app is not built, `/` redirects to `/app/`. The unused `welcome_message` view is removed. Test: `tests/feature/HomeRootTest.php`.


## [1.52.1] — 2026-12-11

### Changed

- WorkSuite UI 0.7.9 (Worksuite-UI `main` 6f678a4). Every vendored `@worksuite/*` 0.7.7 tarball moves to 0.7.9, with `package.json`, `overrides`, the lock and `SHA256SUMS` updated. 0.7.8: the kit's prebuilt browser bundles take the cloud domain from the page instead of a runtime `process.env` read that always fell back to `.com`. 0.7.9: the app launcher is polished: tiles show the short app name (the full name stays in `aria-label`), hover, pressed and the current app look different, the focus ring shows on keyboard focus only, Enter / Space / arrows / Escape work as expected, and every tile uses one fill and border strength (48 px tiles, 24 px icons). No app code changes.

## [1.52.0] — 2026-12-11

### Changed

- WorkSuite UI 0.7.7: full-width, responsive admin and console (owner 2026-12-10; Worksuite-UI#47). `@worksuite/admin-shell` moves from 0.1.12 to 0.7.7, with `@worksuite/shell` and `@worksuite/brand` 0.7.7 vendored beside it (`dependencies` and `overrides`). Pages fill the window beside the rail at every size, with no content max width and 16 / 24 / 32 px padding (phones / from 640 px / from 1920 px). The top bar is the unified WorkSuite bar (ShellFrame `shell`): the AI Studio lockup with the Admin or Console badge, "Go to a screen…" (a search button on phones), the launcher, bell and theme button, and the account menu, always last. Below 1024 px a section's pages are tabs above the page; a section of three pages or fewer (My Workspace, AI Workspace…) has tabs instead of a menu column. The plan card and launcher tiles follow the kit's 0.7 look.
- Contrast: the dashboard's empty-chart text and the console's "All jobs" link in dark mode now pass WCAG AA (found by the new full-width axe check).

### Added

- `frontend/e2e/full-width.spec.ts`: admin `/` and console `/portal` at 375, 412, 768, 834, 1280, 1440, 1920 and 2560 px, light and dark: no sideways scroll, the page fills the window beside the rail, the kit's padding, axe WCAG 2.2 AA; screenshots in the test output folder.

## [1.51.0] — 2026-12-09

### Changed

- The web app's session is HttpOnly cookies only (roadmap SSO-ONEAUTH): the access JWT moved from localStorage to the `aistudio_access` cookie (Path=/api, SameSite=Lax, Secure in production) next to the refresh cookie. Requests from the web app send `X-AIStudio-Web: 1`; sign-in and refresh then answer without tokens in the body, and cookie-carried writes without the header are refused (CSRF). API clients (Bearer) are unchanged. Old `aistudio.access` copies are removed from browsers.
- One emergency admin path: `WSC_SSO_BREAKGLASS` (staff, off while empty, every use audited). Under `oneauth_required` never-linked staff and customer accounts no longer keep password sign-in; `AISTUDIO_ONEAUTH_BREAKGLASS` is retired (ignored, logged).
- `/login` under `WSC_SSO_POLICY=oneauth_required`: the password form sits behind "Emergency administrator sign-in" with an audit notice; no passkey button.
- Security: sign-in return targets reject control characters and spaces (a tab/newline open redirect).

### Added

- Release tooling on main: `tools/wsrel`, `release.config.json` (unit, integration, build, e2e, lint, typecheck, standards, deps_audit, secret_scan, security), `INTRODUCTION.md`, PHPUnit security suite. Taken without the WorkSuite UI 0.3.0 change.
