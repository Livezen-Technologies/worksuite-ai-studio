# Changelog — WorkSuite AI Studio

All notable changes to WorkSuite AI Studio (formerly OllamaHub) are documented here. Each release is
also published as a post on the public blog.

## [Unreleased]

### Changed

- The web app's session is HttpOnly cookies only (roadmap SSO-ONEAUTH): the access JWT moved from localStorage to the `aistudio_access` cookie (Path=/api, SameSite=Lax, Secure in production) next to the refresh cookie. Requests from the web app send `X-AIStudio-Web: 1`; sign-in and refresh then answer without tokens in the body, and cookie-carried writes without the header are refused (CSRF). API clients (Bearer) are unchanged. Old `aistudio.access` copies are removed from browsers.
- One emergency admin path: `WSC_SSO_BREAKGLASS` (staff, off while empty, every use audited). Under `oneauth_required` never-linked staff and customer accounts no longer keep password sign-in; `AISTUDIO_ONEAUTH_BREAKGLASS` is retired (ignored, logged).
- `/login` under `WSC_SSO_POLICY=oneauth_required`: the password form sits behind "Emergency administrator sign-in" with an audit notice; no passkey button.
- Security: sign-in return targets reject control characters and spaces (a tab/newline open redirect).

### Added

- Release tooling on main: `tools/wsrel`, `release.config.json` (unit, integration, build, e2e, lint, typecheck, standards, deps_audit, secret_scan, security), `INTRODUCTION.md`, PHPUnit security suite. Taken without the WorkSuite UI 0.3.0 change.

## [1.50.0] — 2026-12-06 — The sidebar footer (admin-shell 0.1.12)

`@worksuite/admin-shell` 0.1.9 → 0.1.12 (`frontend/vendor/worksuite-admin-shell-0.1.12.tgz`).

- **Settings** (`/settings`, platform configuration) sits at the foot of the rail and the phone drawer for people with
  `settings.view`.
- No plan card: AI Studio has no plan or subscription API for customers to build it from.
- The launcher test reads the shared fallback list's length (13 tiles since admin-shell 0.1.10).

## [1.49.0] — 2026-12-02 — Play a speech row's recording on the dataset screen

Owner, 2026-12-02: "audio file can play via dashboard in data set" (Datasets › Speech · SinhaSpeech ASR, rows like
`audio:sinhaspeech/stratified_v6/train.parquet#0`).

- **Play** under a speech row's instruction loads that row's recording into an audio player. It is fetched with the
  session's token (`GET /api/datasets/items/{id}/audio`, permission `models.view`) and played from a blob.
- `audio:custom/…` rows are read from the custom speech folder (the real path must stay inside it).
  `audio:sinhaspeech/<version>/<split>.parquet#<n>` rows come from the speech service's new
  `GET /clip?file=&row=`, which reads only the parquet row group holding that row (the last 4 groups cached) and
  sniffs WAV / FLAC / OGG / MP3 / MP4 from the bytes. Only `.parquet` files under `CLIP_ROOT`
  (`/srv/sinhala-data/raw`) are read.
- Errors say why: the speech service is not answering (503), pyarrow is missing (503), the file or row is not there
  (404).

**Deploy:** the speech service's venv needs `pyarrow`; restart `aistudio-asr` after copying `deploy/asr/asr_service.py`.

## [1.48.0] — 2026-12-01 — The shared profile menu

Owner spec, 2026-12-01: "Standardized user profile menu". `@worksuite/admin-shell` 0.1.8 → 0.1.9
(`frontend/vendor/worksuite-admin-shell-0.1.9.tgz`).

- The account menu is the shell's `UserProfileMenu`: name, email, the role pill; My Profile on the WorkSuite account;
  Account & Security (AI Studio's own `/account`); Settings (with `settings.view`); Appearance light / dark / system;
  Help & Support; Sign out (unchanged).
- **One theme control:** AI Studio's own Light/Dark/System dropdown (`ThemeMenu`) is gone; the bar has the shell's
  ThemeButton and the profile menu has Appearance, both on the same `useTheme` state (System stays available there).

## [1.47.0] — 2026-12-01 — Two-factor set-up with a QR code, a new key on demand, recovery codes confirmed

Owner, 2026-12-01: "polish modainze oneauth login 2FA setup show QR" (a photo of AI Studio's /login "Set up
two-factor authentication": no QR code, plain steps, the key as text).

- **QR code.** The enforced set-up at sign-in and Account → Security draw the `otpauth://` URI as a QR code in the
  browser (`qrcode-generator` 1.4.4, the same pinned library as worksuite-cloud). The secret never goes to a QR service.
  Apps now show the entry as **WorkSuite (you@example.com)** (issuer was "WorkSuite AI Studio"; entries already added
  keep their old name and keep working).
- **The set-up page** (`/login`, on the auth kit): a three-step guide (install an app with a row of recommended apps,
  scan, enter the code); "Open in authenticator app" (the deep link, for phones); the key behind "Can’t scan? Enter
  the key instead", in groups of four with Copy; six code boxes (`one-time-code`, numeric, paste) that send the code
  as soon as six digits are in; a ring counting down the 30 s window on the server's clock. Light/dark, 360 px up,
  44 px targets, errors as alerts.
- **Wrong code:** the message says to let the phone set its date and time automatically (where that is on iPhone and
  Android) and shows the server's time to compare; the boxes clear and take the cursor back.
- **Start over · get a new key.** Every set-up start issues a NEW secret, and only the newest one can be confirmed: an
  older key (a screenshot, a photo) stops working at once (409 "This set-up key was replaced or has expired", with a
  "Get a new key" button). The pending secret now travels in the setup token encrypted (AES-256-GCM, as stored
  secrets are) with a per-user nonce held 15 minutes in the cache; before, the token carried it in the clear. Set-up
  tokens issued by 1.46.0 are refused; the person just gets a new key.
- **Recovery codes** after turning it on: copy, download, and "I saved these codes somewhere safe" before Continue.
- **Replay:** a set-up confirm turns 2FA on once (the update only lands while it is off); a second confirm with the
  same token is refused and no second set of recovery codes is made. The confirmed step is recorded, so the set-up
  code cannot be used again to sign in. Account → Security refuses a new set-up while 2FA is on (409; turn it off
  with the password first) instead of quietly replacing the authenticator.
- **Window:** unchanged, ±1 step (30 s either side), now a named constant `TotpService::WINDOW`.
- **Limits:** set-up starts 10 per account per minute (sign-in and Account); Account → Security code checks 5 per
  minute (sign-in already had it). Set-up and recovery-code answers send `Cache-Control: no-store` explicitly.
- Tests: `tests/feature/TotpSetupTest.php` (URI, encrypted token, ±1 window, replay, start over, old tokens, limits,
  no secret in logs or the audit trail), `frontend/src/components/TotpSetup.test.tsx`,
  `frontend/src/pages/totpSetupLogin.test.tsx`.

## [1.46.0] — 2026-12-01 — admin-shell 0.1.8: shared launcher and sections; Mac builds work again

Owner, 2026-12-01: "do the per-app header updates" (launcher decision D2).

- The vendored `@worksuite/admin-shell` goes 0.1.5 → 0.1.8 (`frontend/vendor/worksuite-admin-shell-0.1.8.tgz`):
  embedded launcher icons (the same tinted icons as the Cloud Admin under any CSP), one icon style (Heroicons
  outline, stroke 1.5) and the shared rail metrics.
- `frontend/src/layout/launcher.ts` uses the shell's `fetchLauncherApps` / `parseLauncherFeed`: its own feed URL,
  parser and 6-tile fallback are gone; the fallback is the shared 12 tiles. The launcher shows "Staff tools" /
  "Products" (AI Studio under Products).
- **Fix: the case-only file-name clash.** `pages/Models/catalogue.ts` (the built-in model list) is now
  `catalogueData.ts`, so it no longer collides with `pages/Models/Catalogue.tsx` on macOS's case-insensitive disk:
  `tsc -b` and `vite build` pass on the Mac again, and rsync-deploy.sh no longer has to build on the server.

## [1.45.0] — 2026-11-30 — Sign-in on the unified WorkSuite auth kit
Unified login follow-up **F6** ([worksuite-cloud docs/UNIFIED-AUTH-AUDIT.md](https://github.com/Livezen-Technologies/worksuite-cloud/blob/main/docs/UNIFIED-AUTH-AUDIT.md)).
The sign-in pages look like WorkSuite ID's own. Endpoints, fields and every policy are unchanged; no page is removed.
- **The kit:** copied from worksuite-cloud `components/auth` (main 314806e, the same files as CloudPanel and Desk) into
  `frontend/src/auth-kit`; its `tokens.css` is imported and scoped to `.ws-auth`, so the signed-in app is unchanged.
- **`/login` and `/login/link`** share a new `AuthFrame`: the navy brand panel from `lg` up, the kit card, the legal
  footer (Privacy · Terms · Security · Help) and a light/dark toggle wired to AI Studio's own theme (`aistudio.theme`).
  Password, passkey, two-factor code, recovery code, first-time 2FA set-up and recovery codes all sit in it, with the
  kit's fields (Show/Hide on passwords), buttons, passkey button and alerts.
- **One wording:** the staff button now reads **"Continue with WorkSuite ID"** (was "Sign in with WorkSuite Cloud"),
  like the customer button. When both are on, each has a line under it ("For WorkSuite staff." / "For AI Studio
  customers."). The server's sign-in messages say "WorkSuite ID" too.

## [1.44.0] — 2026-11-30 — The shared WorkSuite admin layout
The signed-in frame is now the one every WorkSuite admin uses (`@worksuite/admin-shell` v0.1.5, the Cloud Admin's
layout). Same pages, routes and permissions; nothing changes on the server.
- **Top bar:** WorkSuite logo, an **Admin** badge (**Console** for customer accounts) and a violet **AI STUDIO** badge;
  "Go to a screen…" search over the pages you may open, ⌘K / Ctrl+K palette (a search button opens it on phones),
  the 9-dot launcher (admins only, same feed and fallback list), the notifications bell (same feed, "Mark all
  read", opening an item goes to Notifications), Light / Dark / System, and the account menu (Account security,
  Settings, Sign out).
- **Rail and section menu:** the eight NAV sections are the rail; the section menu shows the active section's pages
  and can be hidden ("Hide menu", remembered in this browser). Phones get one drawer with every section.
- **Breadcrumbs** read section › page (no home icon). The ⌘K palette matches page and section names (no longer the
  one-line descriptions).
- The package is vendored as `frontend/vendor/worksuite-admin-shell-0.1.5.tgz` (the server builds without GitHub
  credentials).

## [1.43.0] — 2026-11-29 — Customers continue with WorkSuite ID (off by default)
Nothing changes when this release is deployed: no customer client is configured and `AISTUDIO_ONEAUTH_CUSTOMERS`
defaults to `local`. SSO Phase C (worksuite-cloud `docs/sso-phase-c-customer-apps.md`); staff sign-in is unchanged.
- **"Continue with WorkSuite ID" and "Create a WorkSuite ID"** on the sign-in page for customers (role `customer`),
  through a new customer client (`WSC_CUSTOMER_OIDC_ISSUER`, default `https://auth.worksuitecloud.com`;
  `WSC_CUSTOMER_OIDC_CLIENT_ID`, `_CLIENT_SECRET`, `_REDIRECT_URI`), kept apart from the staff client. Authorization
  code with PKCE S256, nonce, a single-use state bound to the browser, `prompt=create` for sign-up; the id_token is
  checked against the issuer the sign-in started under, and its email must be verified.
- **Linking by verified email, never merged:** a linked customer signs in; a new address gets a new customer account
  (no password); an unlinked customer account with the same address must prove itself once on `/login/link` with
  its password (and two-step code) or a one-time link mailed to it (1 hour). A link opened in another browser links
  but does not sign that browser in. Staff addresses, `staff:` subjects and accounts linked elsewhere are refused.
  Every outcome is audited (`wsc customer …`).
- **Switch `AISTUDIO_ONEAUTH_CUSTOMERS`:** `local` (default) | `oneauth_optional` | `oneauth_preferred` |
  `oneauth_required`. Under `oneauth_required` password and passkey sign-in are refused for linked customer
  accounts, except `AISTUDIO_ONEAUTH_BREAKGLASS` emails and never-linked accounts. Staff stay on `WSC_SSO_POLICY`,
  which no longer applies to customer accounts.
- **Back-channel logout for customers:** `POST /api/auth/wsc/customer/backchannel-logout` (audience
  `customer-aistudio`). Customer sessions carry their own marker, `sid` and `iss`, so a customer logout token never
  ends a staff session and a staff one never ends a customer session. It keeps working under `local`.
- Database: migration `2026-11-29-000042_AddWscEndedSessionsClient` (`wsc_ended_sessions.client`).

## [1.42.0] — 2026-11-29 — Launcher tiles sign you straight in
Nothing changes when this release is deployed: the new parameters only act when a link carries them, and the
WorkSuite Cloud launcher sends them only once its `LAUNCHER_LOGIN_INITIATION` switch is on.
- **Launcher sign-in** (OIDC third-party-initiated login): `GET /api/auth/wsc/start?iss=…&target_link_uri=…&login_hint=…`.
  A Cloud Admin who clicks the AI Studio tile lands in AI Studio signed in, on the page the link names.
  - `iss` must be WorkSuite Cloud's issuer (the configured one or an accepted one); any other value shows "That sign-in
    link is not for this app" and does not sign in.
  - `target_link_uri` is followed only on AI Studio's own address. Another site, `//host`, `/\host`, `javascript:`,
    another port or scheme is dropped, and the sign-in lands on the dashboard.
  - `login_hint` is passed on to WorkSuite Cloud. A launcher sign-in is never silent (`prompt=none`), so someone not
    signed in to Cloud Admin sees its sign-in page and comes back.
- Without `iss` the start route works exactly as before.

## [1.41.0] — 2026-11-29 — Ready for the WorkSuite API Gateway (off by default)
Nothing changes when this release is deployed: the gateway switch is off, and direct key/secret and access-token calls work as before with it on or off.
- **The public AI API can sit behind `api.worksuitecloud.com`** (`APIM_GATEWAY_ENABLED`, default `false`). Turned on, a call carrying the gateway's signed assertion (`Authorization: WS-API-Gateway …`) is verified against the gateway's published keys: trusted gateway address (`APIM_GATEWAY_TRUSTED_CIDRS`, empty trusts nothing), ES256 signature, issuer, audience `ai-studio`, a 30–60 s lifetime with 30 s clock skew, the exact method and path, and a one-time request id. Turned off, that scheme is refused with `GATEWAY_DISABLED`. See docs/api-gateway.md.
- **A gateway caller uses an existing API key.** A console credential maps to the key bound to it (`gateway_credential_id`, in an allowed console organization, `APIM_GATEWAY_ORGS`); a OneAuth user maps only to their own key for that app, when they are already linked. The key's models, quotas and rate limit apply, narrowed to the gateway scopes (`aistudio.models.read`, `.chat`, `.embeddings`, `.audio`, `.translate`, `.predict`; anything else is refused). File downloads, the dashboard and admin stay off the gateway.
- **Token use is reported to the gateway** in `X-WS-AI-Tokens-In`, `X-WS-AI-Tokens-Out`, `X-WS-AI-Model` and `X-WS-AI-App`, to gateway callers only. Streamed answers are not reported yet (PHP-FPM cannot send trailers); they still count against the key.
- **Audit**: every gateway call, reads included, is recorded with the gateway's request id, subject, credential, client, project, environment and node.
- Database: migration `2026-11-29-000041_AddApiGatewayAssertion` (`api_keys.gateway_credential_id`; table `gateway_seen_jti`).

## [1.40.0] — 2026-11-28 — WorkSuite Cloud sign-in ready to move to auth.worksuitecloud.com
Nothing changes when this release is deployed: every new setting defaults to today's behaviour.
- **The sign-in issuer is one switch** (`WSC_OIDC_ISSUER`): every endpoint comes from that issuer's discovery document, and the keys are fetched per issuer. A sign-in remembers the issuer it started under and the id_token must name that issuer, so changing the setting mid-sign-in fails (or finishes) that one sign-in cleanly.
- **Both WorkSuite issuers are accepted** on account sync events and logout tokens (`WSC_OIDC_ACCEPTED_ISSUERS`, default `https://account.worksuitecloud.com/oauth` and `https://auth.worksuitecloud.com`). Account sync events keep coming from the account issuer after the move.
- **Signing out of WorkSuite Cloud signs you out of AI Studio** (back-channel logout, `POST /api/auth/wsc/backchannel-logout`). It ends the AI Studio sessions made by that WorkSuite Cloud sign-in, or with no session id every WorkSuite Cloud session of that admin. Password and passkey sessions are never touched. Inert until the address is registered in WorkSuite Cloud.
- **Sign-in policy** (`WSC_SSO_POLICY`): `local` (no WorkSuite Cloud sign-in), `oneauth_optional` (default, today), `oneauth_preferred` (the WorkSuite Cloud button leads, the password form sits behind "Use a password instead"; `?local=1` shows it), `oneauth_required` (the server refuses password and passkey sign-in for accounts linked to WorkSuite Cloud, except those in `WSC_SSO_BREAKGLASS` and accounts never linked).
- The audit log records each WorkSuite Cloud sign-in with its issuer and, when sent, how the admin signed in there (`acr`, `amr`).
- Database: migration `2026-11-28-000040_AddWscEndedSessions` (table `wsc_ended_sessions`).

## [1.39.1] — 2026-11-23 — API Keys and API Logs load again
- **Fixed: API Keys, API Logs and the dashboard's recent requests failed with "Request failed (404)".** The request helper treated any path starting with `/api` as already prefixed, so `/apikeys` and `/apilogs` went to the site root instead of `/api/apikeys` and `/api/apilogs`. Only `/api` and `/api/…` count as prefixed now.
- **Fixed: a table's empty message** ("No training jobs yet." and others) sat flush against the card edge as bare text; a text message now shows as the standard empty state.

## [1.39.0] — 2026-11-20 — Admin accounts managed in WorkSuite Cloud
- **Who can use AI Studio is now decided in Cloud Admin.** "Sign in with WorkSuite Cloud" needs an AI Studio grant there, with one of the staff roles Super Admin, Admin, Developer, Support or Viewer (`super_admin`, `admin`, `developer`, `support`, `viewer`). Customer accounts are never handed out this way.
  - An existing AI Studio user is linked by email (any letter case). Someone without an account here gets one on their first sign-in, with no password of its own.
  - The role comes from WorkSuite Cloud each time. Without a grant you see "You don't have access to AI Studio. Ask a WorkSuite Cloud administrator."
- **Account sync**: WorkSuite Cloud tells AI Studio when a grant is added, changed or removed, or an admin is suspended, renamed or re-activated (`POST /api/auth/wsc/provision`, a signed `application/jwt` event checked against WorkSuite Cloud's keys; replayed or expired events are refused).
  - A removed grant suspends the account and signs it out everywhere; its data stays. A new grant re-activates it.
- **Users page**: the role and email of a WorkSuite Cloud account are read-only ("Managed in WorkSuite Cloud"). An AI Studio admin can still suspend it, and WorkSuite Cloud won't undo that.
- **Automatic sign-in**: when you're already signed in to Cloud Admin, opening AI Studio signs you straight in, with no click. It tries once per browser tab, not after you sign out of AI Studio (until you next sign in by hand), and never with `?local=1`. The page you were opening is kept.
- Local-only accounts and password, passkey and two-factor sign-in are unchanged.
- Database: migration `2026-11-20-000039_AddWscAccountSync` (users `wsc_sub`, `managed_by_wsc`, `wsc_disabled`; table `wsc_seen_jti`).

## [1.38.0] — 2026-11-20 — Sign in with WorkSuite Cloud
- **Sign in with WorkSuite Cloud** on the sign-in page, for AI Studio admins. It signs you in to your existing AI Studio admin account when your verified WorkSuite Cloud staff email matches it (any letter case).
  - Accounts are never created this way. Without a matching admin you see "No AI Studio admin account for <email>".
  - Password, passkey and two-factor sign-in work as before.
  - The sign-in is checked end to end: state, nonce and PKCE (S256), and the id_token's signature against WorkSuite Cloud's published keys, its issuer, audience and expiry.
  - Opening AI Studio with `?sso=1` tries a silent sign-in first and falls back to the sign-in page.
  - Set up through the environment only (`WSC_OIDC_ISSUER`, `WSC_OIDC_CLIENT_ID`, `WSC_OIDC_CLIENT_SECRET`, `WSC_OIDC_REDIRECT_URI`). The button stays hidden until all four are set.
- **Apps launcher**: a 9-dot button in the header, for admins, opens the WorkSuite Cloud staff apps (Cloud Admin, CloudPanel, IoT, Desk, AI Studio, Update Center). The list comes from WorkSuite Cloud, with a built-in copy when it can't be reached.

## [1.37.0] — 2026-11-09 — Text to speech
- **Text to speech** on the Speech page and in the gateway (`POST /api/openai/v1/audio/speech`, OpenAI-compatible). Pick a voice, preview how the text will be read, play, stop, and download WAV or MP3.
- **Approved voices only**, as the Sinhala engine spec requires:
  - Every voice declares its language, licence, speaker consent, sample rate and the speed range it was validated for.
  - Withdrawn voices are refused for new audio, and unapproved voices (for example Meta MMS, CC BY-NC) never speak.
  - There is no voice cloning.
- **Voices**:
  - Sinhala and English espeak-ng voices work out of the box (synthetic, no recorded speaker).
  - Approved VITS voices trained on licensed recordings, or Piper voices, are added through a voice catalog.
  - Voices appear in the model registry as `tts:<voice>`, with access by role and a default voice (task "speech").
- **Reading Sinhala text**:
  - Numbers in words using Sri Lankan grouping (ලක්ෂ, කෝටි), rupee amounts, dates and times.
  - A local pronunciation lexicon.
  - A warning when English words appear in Sinhala text.
- **API keys**: a new "Text to speech" scope. Characters read count toward quotas.
- **Server**: install-server sets up the new aistudio-tts service (espeak-ng, ffmpeg). Prometheus probes it, and CI runs its tests with real synthesis.

## [1.36.0] — 2026-11-09 — Node controls, key rotation, quotas, hub search and queue health
- **Node controls**: Restart, Update Ollama and Shut down now work. The node agent (1.7.0) carries them out through a small root-owned helper that does only those three things (the installer prints the one-time setup commands). The server shows the result.
- **Key rotation**:
  - Rotating keeps the old secret working for the grace period you choose (up to 7 days), so apps switch without downtime.
  - Owners are reminded daily when a key is due.
  - Keys can be set to turn off a week after rotation is due.
- **Quotas you can see**: every gateway answer reports requests and tokens left. Keys can cap reply length, and owners hear at 80 % of a quota.
- **Routing**: requests go first to nodes that already have the model in memory, and busy nodes are tried last. Node status stays current even when the queue worker is down, and a status that is out of date shows as unknown.
- **Gateway**: up to 8 answers per request (n), speech translation to English (`/audio/translations`), and the caller's `user` field is recorded. logprobs and text to speech say plainly that they are not available.
- **Hugging Face search** on the Catalogue tab. GGUF models run on Ollama nodes as `hf.co/<repo>`, others on vLLM.
- **Queue page**: shows when the worker is not running, lists stuck and recently failed jobs, and resets stuck jobs. Cancelling a deployment stops its download.
- **Ops and tests**:
  - The daily cache job keeps rate-limit counters.
  - The speech and ML services are monitored.
  - The whole test suite also runs on MySQL 8 in CI.

## [1.35.0] — 2026-11-09 — Audit fixes: security, deploys, background jobs and UI
- **API keys**: you can give your own keys everyday scopes (chat, embeddings, models, speech to text, classify) and up to 600 requests a minute. Download scopes, higher limits and unlocking need an API key administrator. When an administrator changes someone's key, that person can then only rename or disable it. Turning a key off ends its access tokens, so they don't return when it is turned back on.
- **Safer outbound calls**: node and provider addresses are re-checked on every call, and every IPv6 spelling of an internal address is refused.
- **Node agent 1.6.0**: connects to the Studio only over HTTPS, and only runs training code served by your Studio.
- **Gateway**:
  - Repeated wrong API secrets are throttled, and token exchange is limited per IP.
  - Transcriptions count toward quotas.
  - Calls whose provider reports no usage are counted by estimate.
  - Model downloads through the gateway are written to the audit log.
  - `/models` lists only models a working node can serve.
  - finish_reason comes from the provider.
  - Embeddings support `dimensions`.
  - OpenAI's newer models work with max_tokens.
- **Background jobs**:
  - Idle models are now really unloaded, and pinned models stay loaded.
  - A deployment can no longer stay "deploying" for ever.
  - Scheduled jobs never run twice at once.
  - Stale queue jobs are retried or failed.
- **Deploys and servers**:
  - Speech uploads up to 500 MB get through nginx and PHP.
  - Streamed answers are never buffered.
  - Per-IP rate limits apply to the whole API.
  - Deploys stop the queue worker and swap files in at the end; migrations can be safely re-run.
  - Backups can be encrypted and keep monthly copies.
  - Prometheus alerts when the scheduler, the queue worker or the model load policy stop running.
  - CI applies every migration to MySQL 8 and checks the node scripts.
- **UI**:
  - Confirmation boxes no longer show "undefined" as they close.
  - Server edits replace the details window instead of opening on top of it.
  - Only the row you act on shows as busy.
  - Node commands refresh the status.
  - Default-model edits survive a tab switch and are checked before saving.
  - Deployment errors show inline, and statuses use readable labels.
  - The gateway guide is split into tabs.
  - Copy buttons say when copying failed.
  - Chart tooltips follow dark mode.
  - The top bar fits on phones.
  - Wording for servers and nodes is consistent.

## [1.34.0] — 2026-11-09 — Model catalogue and speech models in the registry
- **Model catalogue** (Models → Catalogue): 37 curated models to browse by type and search — general, Sinhala, reasoning and code LLMs, vision and multimodal models, embeddings and Whisper speech models — with size, GPU memory, context, capabilities, licence and source. **Add** registers one for Ollama (its tag) or vLLM / llama.cpp (its Hugging Face id) and can deploy it to nodes straight away; each card shows whether it is already in the registry or on a node.
- **Speech models in the registry**: Discover now adds every speech-to-text model the speech service offers (the built-in Whisper sizes and models trained in the Studio) as `whisper:<name>`. They show where they run (this server's speech service and ready GPU nodes) and get the same access roles, default model (task *transcription*) and 24-hour performance as other models. The Speech page only lists models your role may use and starts on the default.
- **Speech to text in the gateway**: `POST /api/openai/v1/audio/transcriptions` works with OpenAI SDKs — `whisper-1` or no model uses the default, or name `whisper:<name>`; json, text, verbose_json (with word timings), srt and vtt. Needs the new **Speech to text** key scope. Speech models also appear in `/models` for keys with that scope.

## [1.33.0] — 2026-11-09 — Tool calling in the AI API gateway
- **Function / tool calling** on `/api/openai/v1/chat/completions`: send `tools` and `tool_choice` (`auto`, `none`, `required` or one named tool) and get `tool_calls` back in the OpenAI format, with `finish_reason: "tool_calls"`, streamed or not. Send the results back as `tool` messages for the next turn; parallel tool calls work.
- **Works on every engine**: OpenAI-compatible nodes (vLLM, llama.cpp, others) and OpenAI, Ollama, Anthropic Claude and Google Gemini. The gateway translates tool definitions, calls and results to each one's own format: Anthropic tool_use / tool_result blocks, Gemini function declarations and responses, and Ollama tool messages. On Ollama, `required` or a named tool is asked for in a system message, because Ollama has no tool_choice.
- The model must support tools on its engine (for example Llama 3.1+, Qwen 2.5, Mistral on Ollama, or vLLM started with tool parsing enabled). The legacy `functions` parameter is refused with a pointer to `tools`.

## [1.32.0] — 2026-11-09 — Unified OpenAI-compatible AI API gateway
- **One OpenAI-compatible endpoint for every model**: point any OpenAI SDK or tool at `/api/openai/v1` and use `key:secret` or an access token as the API key. Models on Ollama, vLLM, llama.cpp and OpenAI-compatible nodes, and on connected cloud providers, are all reachable through it.
- **Endpoints**: `GET /models` (with type and capabilities, only what the key may use), `GET /models/{id}`, `POST /chat/completions` with **streaming**, `POST /completions`, `POST /embeddings` (float or base64).
- **Request options** are passed to every engine: temperature, top_p, max_tokens, stop, seed, presence and frequency penalties, and JSON mode. Image input works as data: URLs on vision models; `developer` messages count as system messages.
- **The same controls as the rest of the gateway**: key scopes and model list, registry access roles, token quotas, rate limits, node failover (a stream switches nodes when the first one fails before answering), the default model when none is named, and every call logged to API logs.
- **OpenAI-style responses and errors**, `x-request-id` and rate-limit headers, so SDK error handling works as with OpenAI. Tool/function calling is not supported yet and returns a clear error.

## [1.31.0] — 2026-11-09 — AI Model Registry
- **One registry for every model**: LLMs, embedding, speech-to-text, text-to-speech, vision and multimodal models, each with its version, family, parameters, quantization, GPU memory need, max context, capabilities, engine and source. **Discover installed** registers every model already on your nodes, guessing type and capabilities from the name.
- **Deploy to nodes**: pick nodes and the model downloads on Ollama nodes (vLLM / llama.cpp nodes are assigned and show as deployed once they serve it). Nodes with too little VRAM are refused unless you deploy anyway. Each node shows pending, deploying, deployed, loaded or failed. **Update** re-pulls the latest version of the tag everywhere; remove a model from one node, or from the registry.
- **Access by role**: restrict a model to chosen roles in chat and the API gateway; a disabled model is refused for everyone.
- **Performance**: 24-hour requests, tokens, average latency, tokens per second and error rate per model.
- **Automatic loading and unloading**: keep a model loaded on its nodes, or unload it after a chosen idle time (every 5 minutes, new *Model load policy* job).
- **Default models** per task (chat, embeddings, vision, code, transcription and more), globally or for one application; gateway requests without a model use them.

## [1.30.0] — 2026-11-09 — GPU servers and AI nodes
- **More inference engines**: register vLLM, llama.cpp and any OpenAI-compatible server next to Ollama nodes. Their models sync into the registry and serve chat, the gateway and embeddings with the same routing and failover.
- **Node types**: local server, remote dedicated server, cloud GPU instance (provider, region) or Docker container (image), with NVIDIA CUDA, AMD ROCm or CPU-only acceleration, GPU count, VRAM and a concurrency limit.
- **Live utilization**: the node agent (1.5.0) reports GPU use, VRAM, temperature, CPU, RAM and disk with each heartbeat (nvidia-smi, rocm-smi or CPU only) and fills in hardware it detects. Servers shows utilization bars, a 24-hour chart per node, and fleet VRAM use and average GPU load.
- **Availability**: every node is shown as available, busy, degraded, offline or disabled.

## [1.29.0] — 2026-11-09 — API key management, access tokens and OAuth
- **Key types**: personal, application, organization and service-account keys. Everyone with API key access manages their own personal and application keys; organization and service-account keys, and other people's keys, need the new *Manage all API keys* permission (admins).
- **Permissions granted**: Developer and Customer roles can now create, edit, rotate, revoke and delete their own keys and issue access tokens; Admin and Super Admin get every API key permission. Non-admins only see their own keys.
- **Revoke** a key at once and for good; rotating or revoking also kills every access token issued for it.
- **Short-lived JWT access tokens** (15 minutes to 30 days, scope subset) from the dashboard, and an **OAuth 2.0 client-credentials** endpoint: `POST /api/v1/oauth/token`. The gateway accepts them as `Authorization: Bearer`.
- **OpenAI-compatible** `POST /api/v1/chat/completions`.
- **Usage per key**: 30-day requests, tokens, errors, per-model totals and the last 50 requests; rotation-policy reminders ("rotation due"); created / last-used / expiry / status on every key.

## [1.28.3] — 2026-11-06 — Change your own password, and tidier security
- **Change your password** from Account: it signs out your other devices and keeps you signed in here. New passwords need at least 12 characters and can't be a common password or your email.
- **Clearer, safer errors**: unexpected server errors no longer show internal details in production; they are logged instead.
- **Harder to abuse**: two-factor codes can't be reused, training outputs have a size cap, backups can't start twice at once, and new local storage folders must be under the configured base.
- **Tablet layout**: between 1024 and 1279 px the page panel folds away so content has room; the menu button opens every page.
- Better contrast for small text in the header and menus, safer link handling in chat, and the MCP server only listens locally with rate limits.
- The project is proprietary: a LICENSE file now says so.

## [1.28.2] — 2026-11-06 — Security hardening, round three
- **Framework security update**: CodeIgniter 4.7.6 fixes two critical, one high and one medium advisory in 4.7.3.
- **Sessions**: the 14-day sign-in (refresh) token now lives in a secure, script-proof cookie instead of browser storage.
- **Gateway**: API keys stop working when their owner is suspended or removed; gateway downloads serve only released packages, and portal users' private datasets stay private.
- **Outbound requests**: S3 storage and notification webhooks cannot reach internal or cloud-metadata addresses, and the checked address is pinned for the request.
- **Training kits** validate the base model, name and settings, and the generated script can no longer carry injected code.
- **Operations**: a failed health check fails the deploy, only `index.php` runs PHP, assets are compressed, CI audits dependencies and checks deploy scripts, a weekly test restores the latest backup, and site/service monitoring with alerts.
- Quieter dashboards: pages poll quickly only while jobs are running.

## [1.28.1] — 2026-11-06 — Tighter administration rights
- **No privilege escalation**: managing users or roles no longer lets anyone reach more access than they have. Only a super admin can create or edit super admins; nobody can widen their own role or grant permissions they lack; the last active super admin cannot be demoted or suspended.
- **Database backups** in Storage are now super-admin only (they contain password hashes).
- **Two-factor required means now**: turning on "require 2FA" (or changing a user's email) signs that user out everywhere until they set it up.
- Installer rejects database passwords that would break the setup, and the scheduler runs as the web user. MCP server dependencies are free of known vulnerabilities.

## [1.28.0] — 2026-11-06 — Security hardening and a new look
- **New admin layout**: a dark header with search, a section rail and a page panel, full-width pages, and restyled cards, tables, stat tiles and badges in light and dark mode. The product is WorkSuite AI Studio everywhere.
- **Sessions you can end**: signing out ends your sessions on every device, and a password, role or status change takes effect at once. Sign-in is rate-limited per account and per address, and every sign-in attempt is in the audit log (never the password).
- **Safer by default**: the server refuses to start without its own signing secret, node and provider URLs cannot point at cloud metadata addresses, uploads are checked for type, size and text encoding, and downloads and exports are audited.
- **MCP server** (`mcp-server/`): manage AI Studio from Claude or ChatGPT, with read-only mode and per-client secrets.
- **Operations**: a deploy script that backs up the database before migrating, nightly backups, HTTPS and security headers in the nginx config, service sandboxing, Prometheus alerts and a runbook. Every pull request now runs the backend and frontend tests.
- Package rollback in the release registry; faster analytics and gateway routing on large logs.

## [1.27.0] — 2026-10-27 — One-click database restore
- **Restore** on every good run in Storage → Backups: puts the whole Studio database back to that backup. Super Admin only, and you type RESTORE to confirm.
- **Safety backup first** (on by default): the current database is backed up before anything changes, and the restore stops if that fails. After the import, the safety backup — and the backup just restored — are re-listed, so the safety one can undo the restore in one more click.
- The chosen backup is fetched with its checksum and gzip-checked before the database is touched; one restore at a time, never while a backup runs; migrations newer than the backup are re-applied afterwards. Tables a backup left out keep their current contents.
- Progress lives in a file (not in the database being replaced) and shows as a banner on the Backups tab; a notification says when it finished or failed. Runs as a detached `spark storage:restore`.
- A safety backup never prunes old backups, so it cannot remove the one being restored.
- Tested on a scratch copy of the database on the server (backup → change → restore → undo, both backups still listed); the live database was not touched and the scratch copy was dropped.

## [1.26.0] — 2026-10-27 — Model builder (part 4): table models — classic ML on a CSV
- **Table models** (Training page → Table models): upload a CSV (comma, semicolon, tab or pipe; up to 200 MB, 200,000 rows used), pick the column to predict and whether it is a category or a number (or let it decide). Trained on this server with scikit-learn — no GPU, no node — in seconds to minutes, as a detached `spark ml:train-table` process with live progress.
- Columns are typed automatically; identifiers, free text, empty and constant columns are left out (and listed). Logistic/ridge regression, random forest and gradient boosting are compared with 5-fold cross-validation (macro-F1 or R²); the winner is measured once on 20 % of rows it never saw — accuracy and macro-F1 against always guessing the commonest class, or R² and the typical error against guessing the average — then refit on every row.
- **Details & try**: the model comparison, the columns that matter most (permutation importance), what was left out, and a form pre-filled with an example row to predict from.
- **API**: `POST /api/v1/predict {"model", "row" | "rows"}` with the Classify scope; `GET /api/v1/classifiers` now lists table models with their inputs. The ML service (`aistudio-ml`) serves them at `/predict`.
- Tested on the server with a churn table (ID and note columns dropped correctly, accuracy 88 % vs a 64 % baseline) and a price table (R² 0.99); test models removed.

## [1.25.1] — 2026-10-27 — Storage: heartbeat fix for VPS nodes
- The agent heartbeat could not load the VPS storage driver's port offset (the driver shares a file with the others and is not autoloaded on its own); the offset now lives on the base driver. Found by the end-to-end test before any node used it.

## [1.25.0] — 2026-10-27 — Storage (part 3): VPS nodes, database backups, off-site copies
- **VPS / node storage**: a new node type that stores files in a folder on any enrolled server (a VPS, an office machine) running the training agent. The agent (now **1.4.0**) runs a small storage helper on the node (Python standard library, nothing to install) and forwards it through the node's existing tunnel to tunnel port + 2000 on the Studio, so nothing is opened on the node's firewall. Each node has its own storage key, generated on the Studio, sealed with its credentials and only sent in the agent's heartbeat; every upload is checked against its SHA-256 before the node keeps it. One storage node per server; a relative folder is under the agent user's home.
- Tunnel keys now also allow the storage port (tunnel port + 2000). Existing nodes need the agent reinstalled (1.4.0) to serve storage.
- **Off-site copies (disaster recovery)**: a policy can require its copies in at least 2 or 3 regions (each node's Region / site). New copies prefer regions that do not hold one yet, and files short of regions are topped up as soon as a node in a new region is available.
- **Database backups** (Storage → Backups): a scheduled gzipped `mysqldump --single-transaction` of the Studio database, daily or weekly at a chosen hour, kept as files in app "backups" under any placement policy, newest N kept; tables can be left out. Runs as a detached `spark storage:backup` process started by the new `storage_backups` scheduler task (every 5 minutes), with Run now, run history, download, and a notification (plus Slack / email / webhook) when a run fails. The "Studio database" backup is created **off**: the database is about 15.6 GB and the server disk is 90% full, so point it at a node with room before turning it on.

## [1.24.1] — 2026-10-27 — Storage sync fix
- A file below its copy count is topped up only once another eligible node exists, instead of queueing a copy that fails five times and raises a notice (seen with a single active node).

## [1.24.0] — 2026-10-27 — Storage (part 2): files across nodes, replicas, failover, draining
- **Files** across storage nodes: each file is stored by ID (`objects/ab/<uuid>`), never by name, so renames and moves never touch a disk and any node can hold any file. SHA-256 recorded at upload.
- **Placement policies** (Storage → Policies): number of copies (1–5), how nodes are chosen (most free space, node priority, spread evenly), optional node tags, per-app policies and a default ("Default — 2 copies, most free space"). Only active, healthy or degraded, writable nodes with room (10 % margin) are used; a node allocated to apps only takes those apps.
- **Failover**: an upload falls over to the next node if one refuses it; downloads read from the healthiest copy, verify the checksum, fall over to the next copy and mark a damaged one for repair.
- **Background work** every minute (`storage_sync`): extra copies, moves, deletions and repairs; files below their copy count (a node down, a copy damaged, a policy raised) are topped up; failed work is retried 5 times, then notifies and waits for Retry.
- **Draining** a node queues every file it holds to move to other nodes; you are notified when it is empty. A node that still holds files cannot be retired; cancelling a drain drops the waiting moves.
- **File browser** (Storage → Files): apps, folders and breadcrumbs, search, upload, download, rename/move, delete, and per-file copies with "Move elsewhere".
- API: `/api/storage/files`, `/api/storage/policies`, `/api/storage/tasks`.

## [1.23.0] — 2026-10-27 — Storage nodes (part 1): nodes, health, alerts, allocations
- New **Storage** page (Infrastructure → Storage, permissions `storage.view` / `storage.manage`): add, edit, test and remove storage nodes — **local disk** folders, **network mounts** (NFS/SMB mount points; refused while the share is not mounted, so a dropped mount never fills the local disk) and **S3-compatible** buckets (AWS, Garage, MinIO, Wasabi, R2 …, signed with AWS SigV4, path-style or virtual-hosted, under a prefix). S3 keys are stored encrypted (CodeIgniter encrypter; an encryption key was generated on the server) and never shown again.
- **Lifecycle**: testing → active ⇄ draining → retired (and back to testing), with reasons and history; a node that failed its last check cannot be activated; only testing or retired nodes can be removed, and files on them are never deleted.
- **Health checks** every 5 minutes (`storage_health`) and on demand (Test now, `spark storage:check [node]`): capacity, used and free space (quota for buckets), a 4 MB write/read/verify test with write and read speed, response time; health ok / degraded / down; 30 days of history with 7-day charts per node.
- **Alert rules** (unreachable, used %, free GB, response time, write speed; per node or all; warning or error): alerts open and resolve themselves, can be acknowledged, notify in the app, and errors also go to the configured Slack / email / webhook channels. Five starting rules are created.
- **Allocations**: assign a node to apps, services, users or organizations, each with an optional quota.
- First node: "This server — /srv" (`/srv/aistudio-storage`), in testing. Its first check found the server disk 90.3% full (421 of 466 GB) — both disk alerts are open.

## [1.22.0] — 2026-10-27 — Custom speech models; an AI model training page
- **Speech datasets**: Datasets → New dataset → Speech recordings: a zip of audio files (WAV, MP3, M4A, OGG, FLAC, WebM, Opus) with their transcripts in a `metadata.csv` (file, transcript) or a `.txt` beside each file. Recordings are kept in `/srv/aistudio-models/speech-data/<dataset>`; large sets can be imported on the server with `spark datasets:import-speech <dataset> <zip>`.
- Training page → **Create speech model** (recipe `whisper_custom`): fine-tunes Whisper Sinhala (or Whisper Small / Base / Medium) on your recordings with the gentle recipe from the numbers report — encoder frozen, low learning rate, ordinary SinhaSpeech clips mixed in. Staging packs the recordings into one archive and checks there are enough (at least 50). After every epoch it measures word and character error on your recordings and on general Sinhala, keeps the best epoch whose general word error has not risen by more than 3 points, and does not upload a model that is no better than the base.
- A finished speech model is converted to CTranslate2 int8 and added to the speech catalog (`/srv/aistudio-models/asr/catalog.json`): it appears in the Speech page's Model list without a restart (the service re-reads the catalog), and GPU nodes receive the model and catalog with their next sync.
- Public site: an **AI model training** page (`/ai-model-training`) — what you can train, how a run goes from data to a working model, why train with AI Studio, FAQ — written for AI Studio with figures from real runs; linked in the site navigation and footer.
- Tested end to end on the server CPU with 70 SinhaSpeech clips: import, staging, training (the no-improvement guard correctly refused to upload), conversion and install (14 s), transcription with the new model; the test data was removed.

## [1.21.1] — 2026-10-27 — The original WorkSuite logo and icons
- The app, the sign-in page and the public site use the original WorkSuite logo with "AI Studio" beside it; the wordmark swaps to its light-text version in dark mode, and a collapsed sidebar shows the four-square mark. The supplied PNGs had solid backgrounds, so transparent versions were cut from them (`public/brand/worksuite-wordmark*.png`).
- Favicon and app icons drawn from the mark's exact geometry and colours (from the brand motion source): `worksuite-mark.svg` for browsers, pixel-exact 16/32 px PNGs and a multi-size `favicon.ico`, the Apple touch icon (180 px) and 192/512 px icons; theme colour #0A6CFF.
- Training pipelines with a row cap now take an even, stable sample of the whole dataset (by row hash) instead of its first rows, which are often grouped by source or label — a capped news-category run had taken 644 rows of one label and 21 of another.

## [1.21.0] — 2026-10-27 — Text classifiers
- Training page → **Create text classifier**: pick a labelled dataset (text in input — or instruction — and the label in output, 2 to 200 labels), a base model (XLM-RoBERTa base for Sinhala + English, DistilBERT multilingual, or XLM-RoBERTa large), a node and a name. Recipe `text_classifier` fine-tunes it on any node (GPU in fp16, or CPU), reports accuracy and macro-F1 on the dev rows each epoch, keeps the best epoch and uploads it.
- The server checks the data before anything leaves: at least two labels, short labels rather than free text, and which labels have few examples.
- Once trained, the classifier is installed on the server (`/srv/aistudio-models/ml`) and served by the new **ML service** (`aistudio-ml`, 127.0.0.1:8097, loads models on first use, keeps 4 in memory). A newer model with the same name takes over; the older one steps aside.
- **Text classifiers** card on the Training page: labels, accuracy, macro-F1, a **Try it** box with per-label scores, and a ready-made API call. API: `GET /api/ml-models`, `POST /api/ml-models/{id}/predict`, `DELETE /api/ml-models/{id}`; for apps, `POST /api/v1/classify` and `GET /api/v1/classifiers` with the new **Classify text** key scope.

## [1.20.0] — 2026-10-27 — A public website for AI Studio
- Public pages in the Tailwind Plus Radiant design: **Home** (shown at / to visitors who are not signed in; signed-in users still get the dashboard), **Pricing**, **Company** and **Blog**. Ported to the app's React Router instead of a second Next.js server, with Switzer as the site font; the app's own look is untouched.
- Home: the hero, live figures from the system (training rows, speech recordings, model packages, chat models), an app preview and feature sections for speech, custom LLMs, datasets, the API gateway, languages, nodes, automated training, release gates and privacy — drawn in code from real features, with no stock screenshots, made-up customer logos or testimonials.
- Pricing: Starter, Team and Enterprise plans with a feature comparison and FAQ; prices read "Talk to us" until list prices are set in `src/site/pages/Pricing.tsx`.
- Company: mission, figures, values and a contact section; contact details go in `src/site/config.ts` (none are invented).
- Blog: every release from CHANGELOG.md, read at build time — latest three featured, category filter, paging, and a page per release with previous/next.
- The sign-in page uses Radiant's card on the site gradient, keeping password, passkey, two-factor and recovery-code sign-in; it follows dark mode.

## [1.19.0] — 2026-10-27 — Create a custom LLM
- Training page → **Create custom LLM**: name it, pick a base model (Qwen2.5 0.5B / 1.5B / 3B Instruct, SmolLM2 1.7B, or any Hugging Face id), an approved dataset, a node (or any GPU node), training settings, the model's name in Ollama, quantization (Q4_K_M, Q5_K_M, Q8_0, F16) and a system prompt. **Run now** starts it; Automatic retrains when the dataset changes.
- A GPU node trains the LoRA adapter (recipe `text_sft`) and uploads it; the server then builds the model in the background (`spark training:finalize <job>`): merge into the base → GGUF f16 → quantize → `ollama create` with the system prompt → the local node's model list → an Engine text package (downloadable with an API key). Progress shows in the job's phase and log; the result goes to Notifications; the pipeline shows **ready** with **Try in Chat** (Chat honours `?model=`).
- Shared toolkit `/opt/aistudio-llm` (CPU PyTorch, transformers, peft, gguf, llama.cpp convert + quantize), base models cached in `/srv/aistudio-hf`, built models in `/srv/aistudio-models`.
- Tested end to end on the server with Qwen2.5-0.5B: adapter → Ollama model answering in 46 s.

## [1.18.3] — 2026-10-27 — Node speech: agent no longer hangs; GPU self-test
- The speech helper started the node's speech service inside a subshell that kept the agent's output pipe open, so the agent waited forever after starting it — heartbeats stopped and the node never showed as ready. Background processes are now fully detached, and each speech check has a 60 s limit.
- Agent 1.3.2 refreshes the speech helper from the Studio every time it starts, and the helper syncs the speech code before (re)starting the service, so fixes reach nodes on a restart.
- The speech service runs a GPU self-test at start; if CUDA cannot run (missing cuDNN/cuBLAS, driver mismatch) it logs why and serves on the node's CPU instead of failing every request. A GPU failure during a request returns 503 with the real error (it said "Could not read this audio: RuntimeError"), so the Studio moves on to the next target.

## [1.18.2] — 2026-10-27 — Lower speech latency
- Models stay loaded: chosen models are kept in memory (the 3 most recently used, `ASR_KEEP`), and `ASR_PRELOAD` (default the numbers fine-tune) loads at start, so the first piece no longer waits several seconds for a model to load.
- Parallel transcriptions: up to `ASR_PARALLEL` at once (2 on CPU, 3 on a GPU) with as many CTranslate2 workers per model, instead of one global lock where every user queued behind every other. "Busy" now means all slots are in use.
- Live recording: the first piece goes out after ~2 s (words appear sooner), later pieces still wait for a natural pause (4–12 s), and a piece that is all silence is not uploaded at all. Audio was already resampled to 16 kHz mono in the browser.

## [1.18.1] — 2026-10-27 — Every node in Run on; CPU nodes run speech too
- Speech → Run on lists every node. Ready ones can be chosen; the others say why not (training agent not running, agent too old — reinstall to add speech, setting up, disabled, no tunnel). Auto prefers GPU nodes (most GPUs first), then CPU nodes, then this server.
- A node without a GPU runs the speech service on all its CPU cores (agent 1.3.1); the NVIDIA libraries are only installed where there is a GPU.

## [1.18.0] — 2026-10-27 — Speech to text on GPU nodes
- A GPU node's training agent (1.3.0) also runs the speech service on its GPU: it sets up once in the background (faster-whisper with NVIDIA's cuBLAS/cuDNN wheels and a bundled ffmpeg, in conda or venv), downloads the speech code and the Sinhala models (run11, the numbers fine-tune, and Whisper base/small for mixed speech) with its agent token, keeps the service running and forwards it to the Studio on its tunnel port + 1000 with the node's existing tunnel key. New or changed models are picked up every 30 minutes. `/api/agent/asr/manifest` and `/api/agent/asr/file` serve only those files.
- Speech page: **Run on** — Auto (a GPU node whose speech service reported healthy in the last 90 s, else this server), a specific GPU node, or this server's CPU. A node that is unreachable, lacks the chosen model or fails hands over to the next target. Each result says where it ran. The chat voice input uses Auto.
- Fixed: a model key with an underscore (`sinhala_numbers`) was replaced by the default, so choosing the numbers fine-tune ran the original model.
- Node tunnel keys may also listen on tunnel port + 1000; the server's own speech service reports its device and reads ASR_DEVICE / ASR_COMPUTE / ASR_FFMPEG.

## [1.17.10] — 2026-10-27 — The numbers fine-tune is selectable
- Speech to text → Model offers **Whisper Small · Sinhala — numbers (new)**: run11 fine-tuned on number-heavy speech by training job #5 on 2 × Tesla T4, converted to CTranslate2 int8. Not the default while its benchmark against run11 runs.

## [1.17.9] — 2026-10-27 — Large training results upload in pieces
- A node uploads its result in 32 MB parts (`?part=k&parts=n`); the server appends them and hashes the finished file. One 500 MB body exceeded PHP's 128 MB memory limit (the framework reads a request body into memory) and the Whisper model upload failed with HTTP 500 after training had finished. Each part is retried up to 5 times.
- A retry of a job whose training already finished uploads that result instead of training again (the result file is only written after the last epoch).
- The reported upload size is correct (a cached file size was returned).

## [1.17.8] — 2026-10-27 — Multi-GPU training no longer floods GPU 0
- Both recipes wrap the model so each GPU returns only its loss. DataParallel otherwise gathered every output (vocabulary logits for every token, hidden states) onto GPU 0, which ran a 16 GB T4 out of memory in the Whisper run. `expandable_segments` is on to reduce fragmentation, and the out-of-memory handler no longer calls into a failed CUDA context (that turned the real error into "unspecified launch failure").
- On failure the runner sends the last 30 lines of train.log and the error line (it sent 2 lines, often blank).
- Pipeline jobs hide Edit, Mark status and the kit actions: their settings come from the pipeline (the manual Edit form had replaced job #5's settings with kit defaults).

## [1.17.7] — 2026-10-27 — Whisper fine-tune fits a 16 GB GPU; settings and failure reason on the job
- Whisper numbers recipe: once the encoder joins (second half), each step runs as two half-batches with gradient accumulation and non-reentrant gradient checkpointing — same effective batch, far less memory. Job #5 ran out of GPU memory there (14.56 GiB on GPU 0 of 2 × T4).
- A run that crashes after an epoch was saved now uploads that best model instead of losing it ("stopped early" in its report).
- The runner labels a failure by stage ("training failed" instead of always "setup failed"), and the failure reason is stored on the job.
- Training job window: a **Settings** card with what the run was given (epochs, batch per GPU, learning rate, LoRA rank, …, base model, method, recipe, seed, hardware, why it started, attempt) and a **Why it failed** box. The manual "report token" card is hidden for pipeline jobs, whose agent handles reporting.

## [1.17.6] — 2026-10-27 — Full-window training view
- The training job window (live progress, evaluation, charts, log) has a full-window toggle next to Close; the choice is remembered. Any modal can opt in with `expandKey`.

## [1.17.5] — 2026-10-27 — Tunnel-aware health; conda first
- Health score: a node behind the reverse SSH tunnel answers across the internet (~450 ms is normal), so it loses points only above 1 s / 2 s / 4 s instead of 250 ms / 750 ms / 1.5 s. Tunnelled nodes now read 100 at normal latency; local and LAN nodes keep the strict thresholds.
- Training agent 1.2.0 prefers conda whenever it is installed, so training never uses the system Python; python3-venv is the fallback, or forced with `--venv`.

## [1.17.4] — 2026-10-27 — Servers summary counts every GPU
- The CUDA cores, GPUs and VRAM cards counted one GPU per server. They now multiply by each node's GPU count (2 × Tesla T4 + Quadro T1000 = 6,016 CUDA cores across 3 GPUs, not 3,456 across 2), and use the node's recorded VRAM total when there is one.

## [1.17.3] — 2026-10-27 — Training agent fixes; training uses every GPU on a node
- The installer's token check no longer claims a job: it is a probe (`probe=1`). Before, installing the agent while a job was queued handed that job to the installer, which never ran it, so the job sat at "starting" with no reports.
- Reinstalling the agent restarts the service, so a new token takes effect. Before, the running agent kept its old token and every heartbeat was refused (401).
- Both recipes train on every visible GPU (DataParallel: each step's batch is split across the GPUs; batch is per GPU). GPU figures on the Training page cover all GPUs (average load, total memory, hottest GPU).
- The agent reports how many GPUs nvidia-smi sees, and the node's GPU count follows it (enrolment recorded only the first GPU).

## [1.17.2] — 2026-10-27 — Training agent works with conda
- The training agent accepts a node with conda / mamba (Anaconda, Miniconda, Miniforge) instead of python3-venv. The installer finds conda (also in the usual install folders, since the service does not load your shell's conda setup) and remembers its path; the runner then builds one conda env (Python 3.11) per requirements set under `~/.aistudio-agent/conda/`. Nodes with python3-venv keep using venv. Agent 1.1.0 — rerun the install command to switch.

## [1.17.1] — 2026-10-26 — Administrators can place jobs without an allocation
- In My jobs → Placement, an administrator (compute.manage) is offered every node that is enabled and open for training, at full capacity, and the placement is saved as an admin override. Before, the dialog said "You have no node allocations yet" and nothing could be chosen unless an allocation had been made to the admin first. Regular users still see only their allocations.

## [1.17.0] — 2026-10-26 — Automated training: pipelines and node training agents
- **Training pipelines** (Training page): a recipe + its data + a node (or any capable node). With **Automatic** on, the every-minute scheduler queues a run when the data changes (dataset rows, rights, freeze/split, or the prepared files) and once at the start; **Run now** starts one by hand. One run per pipeline at a time.
- **Preparation and validation on the server** before anything leaves: dataset rights must be approved and the category trainable; rows are cleaned (empty, oversized, duplicate rows skipped), split (frozen: its train/dev splits, the locked test split stays; otherwise a stable 95/5), checked against a minimum row count and staged with the recipe's code, requirements and settings. A failure stops the job here with the reason.
- **Training agent** for Linux nodes (`/node/aistudio-agent.sh`, installed from Training → Training nodes → Install agent): a user systemd service that polls `POST /api/agent/heartbeat` every 15 s over outbound HTTPS with its own token, claims a queued job its node can run (GPU recipes need an NVIDIA GPU; the node must be enabled and allowed to train), runs it with the generic runner (`/node/aistudio-train-runner.sh`: fetch the job files, one venv per requirements set, check the GPU, run train.py), stops it within a minute when the job is cancelled, and reports how the process ended.
- **Monitoring, errors and retries**: live progress as before; a job whose process exits without a result, or which goes silent for 15 minutes with no live agent, is retried (up to the pipeline's attempts) and then failed; Cancel and Retry on the job row; the error shows under the job.
- **Notifications** in Notifications (queued, started, retrying, completed, failed, cancelled); completed and failed also go to the configured Slack / Discord / Telegram / email / webhook channels.
- Recipes: `text_sft` (LoRA fine-tune of a chat model on an approved instruction dataset, fp16 + gradient checkpointing for 16 GB GPUs, uploads the adapter) and `whisper_numbers` (Whisper Sinhala numbers fine-tune, uploads the model). Both upload their result to the server.

## [1.16.0] — 2026-10-26 — Training jobs that run on a node and bring their model back
- A training job's runner can fetch its files from the server (`GET /api/training/{id}/files/{name}`) and upload its result (`PUT /api/training/{id}/output/{name}`, raw body up to 4 GB), both with the job's report token. Files live in `writable/training/{id}/files/`, results in `.../output/` — a model trained on a node no longer stays on that machine.
- `deploy/train/whisper_numbers/`: the Whisper Sinhala numbers fine-tune as a node job (CUDA, fp16 autocast, encoder frozen for the first half). `run.sh` fetches the job files, builds its venv once, trains with live progress and GPU figures on the Training page, scores number accuracy (values, article එක not counted) on the dev clips before and after, and uploads the best epoch. A setup or training error marks the job failed.
- Job #3 "Whisper Sinhala — numbers fine-tune (Tesla T4)" is set up for Node_02_MLSP.

## [1.15.0] — 2026-10-26 — Disable a node any time; CUDA cores per server
- **Disable / Enable node** on the Servers page (row menu). A disabled node gets no new chat, gateway, knowledge-base or training work — the gateway and knowledge base skip it, chat refuses it, training allocation reports it — while health checks continue and running jobs finish. The list and detail show a Disabled badge, with when and why. API: `POST /api/servers/{id}/disable {reason?}`, `POST /api/servers/{id}/enable`.
- **CUDA cores per server**: each row (Specs) and the detail page show the server's CUDA cores (per-GPU figure × GPU count) and CUDA version, derived from the GPU model — nvidia-smi does not report core counts. One table (`App\Libraries\GpuSpecs`) now serves the summary card and each server.
- The detail page's hardware tiles wrap long GPU names instead of cutting them off.
- Node enrolment in `format=env` answers 201 like the JSON form, so the install scripts no longer report a successful enrolment as "Enrolment failed (200)".

## [1.14.0] — 2026-10-25 — Download models and datasets with an API key
- Two API key scopes: **Download models** and **Download datasets** (API keys page). Unknown scopes are no longer stored.
- `GET /api/v1/catalog` lists what the key may download: every non-revoked Engine package with its files, sha256, size, licence and state, and every rights-approved dataset with its category, rows, permitted use and rights reference.
- `GET /api/v1/packages/{package_id}/files?path=…` streams a package file with Range support, so multi-GB downloads resume (`curl -C -`); `X-Content-SHA256` carries the expected hash.
- `GET /api/v1/datasets/{id}/download?split=train,dev` streams JSONL with the licence terms in headers. A frozen dataset's locked test split is refused (403); quarantined datasets are not downloadable.
- `spark engine:register-local` (run with sudo) also registers the five Sinhala chat models as GGUF text packages (helalm:4b, llama3-sinhala:8b, sinllama:8b, sinhalallm:1.7b, sinhala-llama-1b) with the licence each model card states, and hard-links every package's files into the download store (no extra disk).
- The API keys page shows download examples.

## [1.13.0] — 2026-10-25 — The Local models set
- Speech to text has a **Model** choice: Whisper Small · Sinhala (default), Tiny, Base, Small, Medium and Large v3 Turbo (multilingual, MIT). The speech service loads a size on first use and keeps at most one extra size in memory. API: `model=sinhala|tiny|base|small|medium|turbo`.
- `spark engine:register-local` registers the set as Engine candidate packages with server-hashed artifacts: the five Whisper sizes, Real-ESRGAN x4plus (BSD-3-Clause, official v0.1.0 weights), RIFE 4.7–4.9 (MIT, ONNX) and MODNet (Apache-2.0, ONNX).
- New Engine tasks for the vision models — Image upscaling, Frame interpolation, Background removal — with release gates (PSNR, mask IoU) that read "insufficient evidence" until a vision test suite runs. Runtimes `onnxruntime` and `pytorch` are accepted.

## [1.12.0] — 2026-10-25 — Spoken numbers become digits
- Speech to text writes spoken Sinhala numbers as digits: "දහයක්" → "10ක්", "පනස් හය" → 56, "දෙදහස් පන්සියයක්" → "2500ක්", and joins "10 ක්" → "10ක්". The article එක / එකක් stays a word. Send `numerals=0` to keep numbers as words.
- The number-accuracy benchmark now compares number values and no longer counts the article එක as a number. Whisper Sinhala's true figure is 37.5% (21 of 56), not 69.9%; the Engine evaluation was replaced with it. Passing the 90% gate needs fine-tuning on number-heavy speech — post-processing cannot fix mis-heard numbers.
- The benchmark scripts are kept in the repository (`deploy/asr/engine_bench.py`, `critical_bench.py`).

## [1.11.0] — 2026-10-25 — One naming convention for datasets
- `spark datasets:organize --standardize` merges fragments of one source into its main dataset (Aya Collection, xP3x, Sinhala 1.5B corpus, Swa-Bhasha word pairs) — only when rights match and nothing is frozen or used by a training job — and renames every dataset as **"<Category> · <Source> — <content>"** (e.g. "Singlish · Swa-Bhasha — word pairs"). Rights stay in their own column, not in the name.
- A standard name carries its category; the v2 mix is now "Instructions · WorkSuite Sinhala v2 — balanced training mix".

## [1.10.0] — 2026-10-25 — Datasets organised for training
- Every dataset has a training category: Instructions, Q&A, Singlish, Translation, Text corpus, Speech, Evaluation only, Reference. Shown as a column on Datasets, with a category filter.
- `spark datasets:organize [--mix] [--target 60000] [--dry-run]` sets the categories and builds **WorkSuite Sinhala v2 — balanced training mix**: fixed category shares (instructions 40%, Q&A 20%, Singlish 15%, translation 10%, corpus 15%), sources weighted by the square root of their size, small specialised sources taken whole up to 500 rows, a Sinhala-quality filter, de-duplicated and frozen 80/10/10 by group. Frozen datasets and quarantined, speech, evaluation and reference sets never enter the mix.

## [1.9.1] — 2026-10-25 — Two-column forms use their full width again
- New training job, API keys, server and training-lineage forms were squeezed into one sixth of their column (labels overlapping, one word per line). A form section's child that does not choose its own width now spans the row.

## [1.9.0] — 2026-10-25 — Engine evaluations from the server benchmark
- `spark engine:record-bench <results.json> [--package id]` records a benchmark run as Engine evaluations (ASR + one per text model), gated by the same release gates as any candidate; `--package` links the ASR result to its package.
- The benchmark is throttled for a shared server: a pause between speech clips so live voice input keeps its turn, and 3 threads for text models.

## [1.8.4] — 2026-10-25 — Voice input no longer waits on silence
- Speech service skips silent audio (a muted or blocked microphone) before any model work: answers in under 0.1 s instead of minutes under load.
- A browser that gives up waiting no longer leaves a BrokenPipeError in the speech service log.
- Each transcription logs its queue wait and run time separately, so a slow reply shows whether the CPU or the queue was the cause.

## [1.8.3] — 2026-10-25 — Chat can no longer starve the server

- Replies are always bounded: the default maximum is 1,024 tokens (it was unlimited) and an unlimited setting is
  capped at 2,048 (`chat.maxReplyTokens`). A small model that rambled held the CPU for over 20 minutes, which made
  other chats time out and left voice input stuck on "Finishing…".
- Chat models use 4 CPU threads unless a model's own configuration says otherwise (`chat.numThreads`), leaving the
  rest of this CPU-only server for speech-to-text and the app.

## [1.8.2] — 2026-10-25 — Chat starts with the default model

- Chat starts with the model marked **default** on the Models page (it took the first model in the list), lists the
  default first with "(default)", and leaves embedding models (bge, MiniLM, mxbai, nomic) out of the picker — they
  cannot hold a conversation.
- `helalm:4b` set as the default model (its Sinhala answers are the best of the installed models).

## [1.8.1] — 2026-10-25 — Voice input fixes (Safari, cancel, feedback)

- **Safari:** the audio engine is resumed explicitly when recording starts. Safari created it paused (it was not
  started inside the tap itself), so voice input recorded silence and typed nothing.
- **"Finishing…" can be cancelled:** the button stays active and drops the pieces still being transcribed; on the
  Speech page a Cancel link does the same. A piece that takes over 60 seconds is skipped with a message.
- **Feedback:** after stopping, "No sound reached the microphone" or "No speech was recognised" instead of an empty
  box.
- Speech service logs one line per transcription (audio length, peak level, time, characters) for diagnosis.

## [1.8.0] — 2026-10-25 — Voice input in Chat, Sinhala + English speech

- **Voice input in Chat:** a microphone button beside the message box. Speak and the words are typed in as you
  talk (Whisper Sinhala on the server); the button turns into a red recording pill with live sound bars, a timer and
  Stop, and the message stays editable before sending. A small switch picks Sinhala (default), Sinhala + English or
  English, remembered per device.
- **Sinhala + English (mixed)** on Speech to Text and in Chat: speech is cut at pauses, each phrase is identified as
  Sinhala or English (Whisper base) and transcribed by the right model — Whisper Sinhala, or OpenAI Whisper small for
  English — so both appear in their own script, tagged per line. English words inside a Sinhala sentence still come
  out in Sinhala letters. Neighbouring phrases share one pass; sub-word tails are dropped.
- The live recording engine is now one shared hook (`useLiveTranscriber`) used by the Speech page and Chat.
- Speech service: multilingual models `faster-whisper-small` and `faster-whisper-base` (MIT), 6 CPU threads, and a
  higher CPU priority (`Nice=-5`) so voice input stays responsive while Ollama is answering chats.

## [1.7.0] — 2026-10-25 — Live transcription, captions and subtitles

- **Live transcription:** while you record, speech is cut at natural pauses (4–12 s) and each piece is transcribed
  as you keep talking, so lines appear with their times during the recording. The whole recording is kept for
  playback and captions.
- **Recording animation:** live audio bars driven by the microphone, a LIVE badge, pulsing stop button and timer;
  respects reduced motion.
- **Captions & subtitles:** per-word timings from the model; captions follow subtitle conventions (characters per
  line, lines per caption, longest time on screen, new caption at pauses and sentence ends, never overlapping);
  a caption editor (times and text per line, add / remove, click a time to jump there); `.srt` and `.vtt` downloads.
- **Video:** upload MP4, MOV or WebM video (up to 500 MB) and preview it with the subtitles over the picture; audio
  previews show the current caption under the player.
- Speech service: word timings (`words=1`), a fast greedy mode for live pieces (`fast=1`), uploads spooled to a
  temporary file so MP4/MOV with a trailing index decode, silence skipped in every mode and punctuation-only lines
  dropped. Caption rules covered by unit tests.

## [1.6.1] — 2026-10-25 — Stream speech uploads

- `POST /api/speech/transcribe` streams the uploaded audio from disk to the speech service instead of reading it
  into PHP memory, so long recordings (up to 60 MB) stay within PHP's memory limit. Verified: 42 MB / 22.7 min of
  audio transcribed with 2 MB peak PHP memory in 160 s.

## [1.6.0] — 2026-10-25 — Speech to Text

- New **Speech to Text** page (AI Workspace → Speech to Text, `/speech`): record from the microphone (live level
  meter, timer, 10-minute cap) or upload / drag in an audio file (WAV, MP3, M4A, OGG, WebM, FLAC, up to 60 MB),
  choose Sinhala, English or automatic detection, and get the transcript — editable, with time-coded lines, Copy,
  `.txt` and `.srt` subtitle downloads, and **Send to chat**. Audio is transcribed on the server and not stored.
- API: `GET /api/speech/status`, `POST /api/speech/transcribe` (multipart `audio`, `language`), permission `chat.use`.
- Engine: the local **aistudio-asr** service (`deploy/asr/asr_service.py`, `deploy/aistudio-asr.service`) keeps
  Whisper Sinhala (SinhaSpeech whisper-small run11, CTranslate2 int8 via faster-whisper) loaded on 127.0.0.1:8096
  and decodes any browser or phone audio with ffmpeg; one transcription at a time.

## [1.5.7] — 2026-10-25 — Speech models on the Models page

- The Models page gains a **Speech models** section listing the Sinhala Engine's speech-recognition and voice
  packages (e.g. Whisper Sinhala via faster-whisper): type, runtime and quantisation, size, licence and release state,
  each linking to its package. Speech models don't run in Ollama, so they stay out of the node list and the Chat
  model picker.

## [1.5.6] — 2026-10-25 — Datasets list fixed

- The Datasets list no longer lets long descriptions stretch the table and crush the Created column: name and
  description are one line each (full text on hover), and every other column stays on one line.
- New columns: dataset number (#) and Rights (Approved / Quarantined / Withdrawn, with icon and text); a rights
  filter with counts; search also matches the dataset number; newest first.

## [1.5.5] — 2026-10-25 — Polish and de-duplicate datasets

- `php spark datasets:polish [ids…] [--cross] [--drop-empty] [--dry-run]` cleans datasets with set-based SQL (minutes
  for millions of rows): strips control and invisible characters but keeps the zero-width joiner Sinhala needs
  (ශ්‍රී, ක්‍ය), collapses spaces and blank lines, drops empty rows, answers identical to the question and outputs
  over 8,000 characters, then removes duplicates inside each dataset. Hashes and token estimates are recomputed
  exactly as an import computes them.
- `--cross` keeps each row once across datasets — in an approved dataset before a quarantined one, then in the
  larger one; `--drop-empty` deletes datasets left empty. Frozen datasets are never changed.

## [1.5.4] — 2026-10-25 — Stream large dataset imports

- `spark datasets:import` streams `.jsonl` files line by line (`DatasetService::importJsonlFile`), inserting in
  batches of 1,000 with progress every 50,000 lines, so open corpora of millions of rows import without loading the
  file into memory. Same rules as an upload: field aliases, duplicate skipping, token estimates, group keys.

## [1.5.3] — 2026-10-25 — Freeze and export from the command line

- `php spark datasets:freeze <id> [--train 0.8] [--dev 0.1]` — the Splits tab's freeze (grouped, deterministic,
  new manifest version) for scripted pipelines.
- `php spark datasets:export <id> <dir>` — writes a frozen, rights-approved dataset's `train.jsonl` and `dev.jsonl`
  plus `manifest.json` (version, manifest and split hashes) for a training runner. The test split is never exported
  (TRNPIPE 003); unfrozen or unapproved datasets are refused.

## [1.5.2] — 2026-10-25 — Imports keep group keys

- Dataset imports (upload and `spark datasets:import`) now keep an optional `group_key` (or `group`) field per row.
  Rows that come from the same source item — a speaker, a document, or a Sinhala sentence and its Singlish form —
  share a key, so freezing keeps them in the same train / dev / test split and the locked test set cannot leak into
  training (TRNPIPE 003). Verified: 400 grouped rows frozen, no group split across sets.

## [1.5.1] — 2026-10-25 — Server-side dataset import

- `php spark datasets:import <file>` imports a JSONL / JSON / CSV file that is already on the server into a new or
  existing dataset (`--dataset ID`), through the same import as an upload (field aliases, duplicate skipping, token
  estimates), and records source, permitted use and rights in the same step; `--approve` follows the Governance
  tab's rule (refused unless source, use and rights are all given). For open corpora too large for the browser.

## [1.5.0] — 2026-10-24 — Sinhala AI Engine: release core (Phase 0 + 1)

### Phase 1 — release core
- **Sinhala Engine** sidebar section with Engine Overview (S01), Evaluations with the gate checklist and dual
  approval (S07), Approvals queue (S08), Package registry (S09), Package detail with lifecycle, artifacts, signed
  manifest and history (S10), and Bindings per task × device profile with activation and rollback (S11).
- Datasets gain **Governance** (rights, consent, approve / withdraw — S02) and **Splits** (grouped freeze, hashes,
  coverage — S03) tabs; Training jobs gain **Lineage** (S05) and show the server's refusal when a kit is blocked.
- API: `GET /engine/evaluations/{id}`, `GET /engine/packages/{id}` (with `allowed_next` and the `missing` evidence),
  `POST`/`DELETE /engine/packages/{id}/artifacts` (server-side sha256), `GET /engine/approvals`,
  `GET`/`PUT /engine/bindings`, `POST /engine/bindings/rollback`; `split_counts` and `group_coverage` on datasets.
- Migration `2026-10-24-000014_CreateEngineBindings` (task × profile bindings, backfilled from active packages;
  engine.* permissions granted to admin roles).
- Behaviour changes: training kits need a frozen, non-withdrawn dataset (409); `engine.sign` no longer falls back
  to `models.manage`; activation verifies the package signature; a candidate can be registered before its
  artifacts are uploaded.
- Verified locally end to end (35 checks: rights → freeze → kit → evaluation → dual approval → upload → lifecycle →
  signed manifest → activate → rollback → permissions) on a fresh database.

### Phase 0 — backend from PR #1

Implements the AI Studio side of the **WorkSuite Sinhala AI Engine SRS v1.0**
(`docs/sinhala-ai-engine/SRS.md`; mapping in `docs/sinhala-ai-engine/IMPLEMENTATION.md`).

- **Dataset governance** (TRNPIPE 001/003/006): rights & provenance fields, quarantine until approved,
  grouped deterministic train/dev/test freeze with manifest + split hashes, withdrawal.
- **Training lineage** (TRNPIPE 002): kits export train + dev only (locked test split stays on the server),
  write `lineage.json`, and record dataset/config hashes and seed on the job.
- **Evaluation reports & release gates** (§17): `EngineGateService` with SRS thresholds per task,
  ≤2-point regression and stratum rules, dual approval (release owner + language lead).
- **Signed model packages** (§10.1, §14.5, ADM 001–004, SEC 007): lifecycle state machine, artifact/licence
  checks, Ed25519 detached signatures, atomic activation and rollback.
- New API group `/api/engine/*`, permissions `engine.view|manage|sign`,
  migration `2026-10-24-000013_CreateEngineReleaseZone`.

## [1.4.0] — 2026-10-24 — WorkSuite AI Studio redesign

The whole admin UI is rebuilt as **WorkSuite AI Studio** on Tailwind CSS v4 (Tailwind Plus v4 application UI
patterns), in the WorkSuite design language, with full light/dark/system themes and phone, tablet and desktop
layouts. The original React source was not on the server, so the frontend is recreated in `frontend/` against the
unchanged API; every screen keeps the features of 1.3, recovered from the shipped bundle. No backend changes.

### Foundation
- `frontend/`: Vite 6 + React 19 + TypeScript, Tailwind CSS v4, Headless UI, Heroicons, TanStack Query, Recharts 3 —
  the same stack as WorkSuite. Builds into `public/app/` and serves from `/` exactly as the live nginx expects.
- WorkSuite tokens (slate neutrals, blue-600 accent, `brand-*` utilities), class-based dark mode with Light / Dark /
  System, applied before first paint; reduced-motion respected.
- Shared component kit: buttons, form controls with field errors, cards, stat cards, meters, badges with one
  status→colour map, data table with built-in skeleton / error-with-retry / empty states, pagination, tabs, segmented
  control, modals, form modals, confirm dialogs, row action menus, toasts.
- App shell: WorkSuite-style sidebar with the same six sections, routes and permissions as 1.3 (drawer on phones),
  sticky header with ⌘K page search, notifications popover with unread count, theme menu and user menu,
  breadcrumbs, skip link, per-page error boundary and permission guard; old `/apikeys`, `/apilogs`, `/dashboard`
  URLs redirect.
- API client: `{status, message, data}` envelope, field errors from 422s, one-shot access-token refresh on 401,
  NDJSON streaming and authenticated downloads.
- New sign-in screen. Sessions from 1.3 are not carried over: everyone signs in once after the update.

### Screens
- **Dashboard:** the 8 KPI cards plus GPU, gateway error rate and active users; 24 h requests, 7-day tokens, model
  usage, node health (worst first), recent gateway activity; live every 15 s.
- **Monitoring:** health summary from `/health`, per-node CPU/RAM/disk/GPU with in-session trend lines, health score,
  heartbeat, re-check with per-node latency; choosable auto-refresh.
- **Analytics:** 7 / 30 / 90 / 365-day ranges, requests, tokens, latency, model popularity, gateway outcomes donut.
- **Servers:** Ollama nodes and OpenAI / Anthropic / Gemini providers, health checks, node controls, a detail dialog
  with hardware, health history and installed models (`/servers/:id` links still work).
- **Models:** sync, catalogue install with streamed pull progress, load/unload, default, delete, full model config.
- **Queue:** jobs with counters, filters, enqueue with priority/payload, retry/cancel, job detail; scheduled tasks
  with schedule picker, enable switch and Run now.
- **Model Studio, Datasets, Training (SinLama):** presets, GGUF / LoRA uploads with progress, streamed build log,
  model cloning; dataset import, preview, dedupe, clean, export; training jobs with all hyperparameters and kits.
- **Chat:** sessions with rename/delete/export, streamed replies with a safe Markdown renderer and code copy, stop
  and regenerate, image attachments for vision models, start from an agent or a saved prompt.
- **Prompt Library, Knowledge Base, AI Agents:** search and filters, variable fill-in, file upload to knowledge
  bases, retrieval test with top-k, agent tools/knowledge/API access and one-click chat.
- **API Keys:** scopes, rate and token quotas, allowed models/IPs, expiry; a copy-once secret reveal with a curl
  example; gateway endpoint reference. **API Logs** and **Audit Logs:** filters and a detail view per entry.
- **Users, Roles, Settings:** search and filters, suspend/reactivate, a grouped permission matrix, six settings
  groups with unsaved-change tracking and write-only secrets.
- **Notifications:** All/Unread, mark one or all read, broadcast and channel test for admins.

### Notes
- Everyone signs in once after the update (1.3 sessions are not carried over).
- Not possible without backend changes: per-API-key analytics, before/after diffs in the audit log, per-chat
  parameters and knowledge-base retrieval in chat.

## [1.3.0] — 2026-06-29 — SinLama AI (Sinhala LLM platform)

Integrates the SinLama blueprint into the existing platform (new sidebar section **SinLama**).

### S1 — Model Studio (`/studio`)
- Build custom models via Ollama's structured `/api/create`: pick a **base model + Sinhala
  persona system prompt + parameters** (optionally quantize), or **import a trained GGUF** /
  attach a **LoRA adapter** (uploaded straight into the node's blob store via
  `/api/blobs/sha256:…`). Streams create progress; auto-syncs the model list so the new model
  appears in Chat + gateway immediately. 5 SinLama presets ship in code (Assistant persona,
  Translator si⇄en, Support agent, Writer, Code — Sinhala system prompts + tuned params).
- `OllamaService`: `createModel()`, `copy()`, `blobExists()`, `pushBlob()` (streamed from disk).
- New `ModelStudioController` (`/api/studio/{presets,upload,create,copy}`).

### S2 — Dataset Manager (`/datasets`)
- Alpaca-style instruction datasets: upload **JSON / JSONL / CSV** (field aliases
  question/answer, prompt/response recognised), automatic duplicate skip, **dedupe** &
  **clean** passes, token estimates (~1 tok / 3 bytes — Sinhala-aware), searchable row
  preview, per-row delete, **export Alpaca JSONL**.
- Tables `datasets` + `dataset_items` (migration `…000011_CreateSinlamaTables`),
  `DatasetService`, `DatasetsController`.

### S3 — Training Manager (`/training`)
- LoRA/QLoRA job records with hyperparameters (epochs/LR/rank/alpha/batch/grad-accum/
  max-seq/GGUF quant). **Generate kit** → zip of `train.py` (Unsloth + PEFT + TRL, Alpaca
  format, GGUF export), `dataset.jsonl`, `README.md` with RunPod/Colab steps — because this
  server is CPU-only, training runs on an external GPU; the resulting GGUF is imported via
  Model Studio (job statuses: draft → kit_ready → running → completed → imported).
- Table `training_jobs`, `TrainingService`, `TrainingController`.

### S4 — Sinhala gateway endpoints + prompt pack
- Gateway: **`POST /api/v1/translate`** ({model, text, target?: si|en} — auto-detects and
  flips languages; Singlish treated as Sinhala) and **`POST /api/v1/summarize`**
  ({model, text, language?, sentences?}). Both use the `chat` scope and work with local
  and external-provider models.
- Migration `…000012_SeedSinhalaPrompts` seeds 6 Sinhala prompts (category **Sinhala**) into
  the Prompt Library: SinLama persona, translate si/en, Singlish→Sinhala script, grammar
  correction, summariser.

## [1.2.1] — 2026-06-29 — Browse & install models from a catalogue

### Added
- **Model catalogue in the Install dialog** (Models page). The old free-text "Pull model" box is
  now a searchable, category-filtered catalogue (`MODEL_CATALOG` in `api/models.ts`) of ~28 popular
  Ollama-library models grouped **General / Reasoning / Code / Vision / Embedding**, each showing an
  approximate size, a one-line description, and a **vision** tag where applicable. Click to select,
  then Install; already-installed models are marked (handles the `:latest` alias). A custom field
  still accepts any other `ollama.com/library` tag. The node picker lists only Ollama nodes
  (external providers can't pull library models). Frontend-only — uses the existing pull-stream
  endpoint. Button relabelled "Install model" / "Browse & install".

## [1.2.0] — 2026-06-29 — External LLM providers (OpenAI / Claude / Gemini)

### Added
- **Connect commercial LLM APIs as model sources.** A registered "server" now carries a `kind`
  (`ollama` | `openai` | `anthropic` | `gemini`). External providers store their API key in
  `auth_token` and an optional base URL in `api_url`; their models flow into the existing `models`
  table, so they appear in the **Chat playground** picker and the **`/api/v1` gateway** alongside
  self-hosted Ollama models — no separate plumbing.
- **`ProviderService`** — one streaming client across all kinds. Adapters:
  - OpenAI → `POST {base}/chat/completions` (SSE, `stream_options.include_usage`).
  - Anthropic → `POST {base}/messages` (SSE, `x-api-key` + `anthropic-version: 2023-06-01`,
    extracts the system turn, `max_tokens` 4096).
  - Gemini → `POST {base}/models/{m}:streamGenerateContent?alt=sse` (`systemInstruction`, key in query).
  Translates the Ollama message shape (incl. base64 `images[]` for vision) per provider, normalises
  usage to `{prompt_tokens, completion_tokens, total_ms}`, and surfaces provider error bodies.
- **Model discovery** — `ProviderService::listModels()` fetches each provider's catalogue
  (OpenAI `/models` filtered to chat models, Anthropic `/models`, Gemini `:generateContent`-capable),
  with curated fallbacks (e.g. `claude-opus-4-8`, `gpt-4o`, `gemini-2.0-flash`). `ModelService::syncServer()`
  and `ServerService::check()` are provider-aware; adding a provider auto-syncs its models.
- **Servers UI** — the add/edit modal has a **Type** selector (Ollama node / OpenAI / Anthropic /
  Gemini); choosing a provider swaps the node specs for an **API key** + optional **base URL**, and
  the table tags provider rows. API keys are write-only (blank on edit keeps the existing key).

### Migration
- `2026-06-29-000010_AddProviderKind` — adds the `servers.kind` ENUM (default `ollama`; existing
  nodes unaffected).

## [1.1.0] — 2026-06-29 — Vision chat + more models

### Added
- **Vision / image analysis in Chat** — the chat now accepts image attachments so vision models
  can analyze screenshots. `ChatController::chat()` takes `images[]` (data-URI prefix stripped),
  defaults the prompt for image-only messages, and attaches them to the latest user turn in
  Ollama's vision format. React composer gains an attach button (shows an **eye** icon for vision
  models via `isVisionModel()`), multi-image previews with remove, and thumbnails in the chat
  bubble. 8 MB / 4-image client cap.

### Models (on 40.160.57.17)
- Pulled **qwen2.5:3b** (general), **moondream** (fast vision), **llava:7b** (vision) — alongside
  the existing llama3.2:1b.

### Verified
- End-to-end on the live node: attached a generated screenshot and both **moondream** (~28 s) and
  **llava:7b** (~69 s, CPU) returned an analysis through the platform chat stream. Local attach UI
  (preview chip + remove + send) confirmed in the browser.


## [1.0.0] — 2026-06-29 — Phase 10: Reverse-proxy/LB + deploy hardening

### Added
- **ErrorBoundary** wrapping every page so a single component error shows a recoverable
  panel instead of white-screening the SPA.
- **Load-balancing config** — new `gateway` settings group (strategy: round_robin | random |
  least_busy; failover; include-degraded; sticky; max_retries; health interval). `ApiGatewayService`
  now orders candidate nodes by the configured strategy (round-robin rotation, seeded shuffle, or
  least-busy by recent api_logs) and honours the failover toggle. Surfaced as a **Settings →
  Load Balancing** tab.
- **Deployment artifacts** under `deploy/` — `install-server.sh` (Ubuntu 24.04 provisioning:
  nginx, php8.3-fpm, MySQL, Redis, Ollama, Prometheus + node_exporter, migrate/seed, systemd
  queue worker, schedule cron), `nginx-ollamahub.conf` (SPA fallback + long stream timeouts),
  `ollamahub-queue.service`, `prometheus-ollamahub.yml`, `rsync-deploy.sh`, `env.production.example`.

### Fixed
- **Chat session `touch()`** updated only `updated_at` (not in `allowedFields`), so CI4 stripped
  it to empty → "There is no data to update" at the end of a real stream. Now uses the query
  builder to bump the timestamp. (Surfaced only against a live node during deployment.)

### Deployed
- **LIVE on http://40.160.57.17/** — provisioned the full stack (nginx, php8.3-fpm, MySQL 8,
  Redis, **Ollama 0.30.11 CPU-only**, Prometheus + node_exporter), migrated/seeded, started the
  systemd queue worker + schedule cron. Registered the local node (**online, health 100**), pulled
  **llama3.2:1b**, and verified a **real streaming chat** (62 tokens / 4 s) with persisted history,
  plus live Prometheus metrics (cluster + per-node CPU/RAM/disk).

### Status
- **Feature-complete (all 10 phases) and deployed.** TODO: point a domain at the server +
  Let's Encrypt SSL (`certbot --nginx`), then flip `app.baseURL`/`forceGlobalSecureRequests`.

## [0.9.0] — 2026-06-29 — Phase 9: Queue Manager, Scheduler, Analytics

### Added
- **Schema** — `queues` (DB-backed job queue, Redis-ready) and `cron_jobs` (scheduled maintenance).
- **QueueService** — enqueue / atomic claim (concurrency-safe) / process with retry+backoff;
  handlers for `sync_models`, `health_check`, `pull_model`, `generate_report`, `cleanup_logs`, `noop`.
- **SchedulerService** — seeds 6 default jobs (health check, sync models, cleanup logs, clear cache,
  daily report, backup), preset schedules (every_minute…weekly), due detection, run-now.
- **AnalyticsService** — daily requests, token usage, model popularity, response-time, gateway
  outcome breakdown, totals; plus `report()` rollup into `usage_statistics`.
- **Commands** — `spark queue:work` (worker) and `spark schedule:run` (cron entrypoint).
- **APIs** — `/api/queue` (list+stats, enqueue, work, cancel, retry), `/api/cron` (list/toggle/
  set-schedule/run), `/api/analytics`. Gated by `queues.*` / `analytics.view`.
- **React** — Queue page (Jobs tab: stat cards + table + enqueue + run-worker + cancel/retry;
  Scheduler tab: jobs with inline schedule edit, enable toggle, run-now) and Analytics page
  (5 recharts + totals, time-range selector).

### Verified
- Enqueue→work processed 3 jobs (incl. real health-check/sync); `spark queue:work` + cron seed/run/
  toggle; `generate_report` rolled up usage stats; analytics charts render real DB data.

## [0.8.0] — 2026-06-29 — Phase 8: Prompt Library, Knowledge Base, AI Agents

### Added
- **Schema** — `prompt_templates`, `knowledge_bases`, `knowledge_documents`, `knowledge_chunks`
  (with `embedding` LONGTEXT), `agents`.
- **KnowledgeService** — document ingest → paragraph-aware chunking (with overlap) → best-effort
  embedding via a node's Ollama `/api/embed`; retrieval by **cosine similarity** when embeddings
  exist, **tokenised keyword** fallback (ranked by word matches) otherwise. (OllamaService got `embeddings()`.)
- **APIs** — `/api/prompts` CRUD (auto-extracts `{{variables}}`), `/api/knowledge` (bases CRUD,
  add text/file documents, delete, **search**, reindex), `/api/agents` CRUD. File ingest supports
  text types (txt/md/csv/html/json). Gated by `prompts.*` / `knowledge.*` / `agents.*`.
- **React** — Prompt Library (category cards, variable tags, copy), Knowledge Base (collections +
  detail modal: documents, add-text, **live retrieval test**, re-embed), AI Agents (avatar, model,
  temperature, KB, tools, API-access — full builder).

### Fixed
- TINYINT/string gotchas in the new pages: `bytes()` crashed on a string `size_bytes`
  (`.toFixed` on a string) — coerce with `Number()`; `embedded`/`api_access` `"0"`/`"1"` strings
  compared with `Number(x) === 1`.

### Verified
- Prompt variable extraction, KB ingest→chunk→**keyword retrieval in the UI** (score 0.4 on the
  refund-policy doc), agent builder with KB/model/tools. Vector search activates once a node with
  an embedding model is online.

## [0.7.0] — 2026-06-29 — Phase 7: Users, Roles, Audit, Notifications, Settings

### Added
- **Schema** — `audit_logs`, `notifications`, `settings` (grouped key/value).
- **AuditFilter** (after-filter on `api/*`) — transparently records every mutating request
  (POST/PUT/PATCH/DELETE) with acting user (from JWT), action label, method, path, status, IP.
- **SettingsService** — grouped config (general/ai/smtp/storage/notifications) over defaults,
  with secret masking on read and masked-placeholder-preserving save.
- **NotificationService** — in-app notifications + best-effort dispatch to Slack/Discord/
  Telegram/generic webhook (real POSTs) and SMTP email.
- **APIs** — `/api/users` CRUD (guards self-delete + last-super-admin), `/api/roles` (+ permission
  catalog, custom-role create, `syncPermissions`, system-role protection), `/api/audit` feed,
  `/api/notifications` (feed/read/broadcast/test), `/api/settings/{group}` get/save. Gated by the
  matching `*.view`/`*.manage` permissions.
- **React** — Users (CRUD + role/status), **Roles** (cards + grouped permission-matrix modal with
  toggle-all, custom-role builder, super-admin lock), Audit (filterable feed), Notifications
  (in-app feed + broadcast + channel test), Settings (5 tabs, secret masking).

### Verified
- Users/roles CRUD, custom role "Auditor" creation, settings persistence + SMTP secret masking,
  notification broadcast→feed + channel dispatch report, and the **audit log auto-capturing**
  every mutation this session (create users/roles, update settings, broadcast) with attribution.
  Permission matrix correctly reflects each role's real grants in the UI.

## [0.6.0] — 2026-06-29 — Phase 6: API Gateway + API Logs

### Added
- **Schema** — `api_keys` (key/secret-hash, scopes, allowed models/IPs, daily/monthly token
  limits, per-minute rate, status/expiry) and `api_logs` (per-request: endpoint/model/node,
  tokens, latency, status, IP, error).
- **ApiKeyFilter** — authenticates `/api/v1/*` via `X-Api-Key`/`X-Api-Secret` (or
  `Bearer key:secret`), enforcing status/expiry, IP allowlist, and a per-minute rate limit
  (framework throttler). Validated key stashed in `$_SERVER['ohub_api_key']`.
- **ApiGatewayService** — round-robin node selection across online replicas hosting a model
  (cache-rotated) with caller-side **failover**, request logging, daily/monthly **token-quota**
  checks, and available-models listing.
- **Gateway `/api/v1`** — `chat`, `generate`, `embeddings`, `models`. Enforces per-endpoint
  **scopes** + **allowed-models**, routes with failover, and logs every call (success + error)
  with token accounting. (OllamaService gained `embeddings()`.)
- **Dashboard** — `/api/apikeys` CRUD with **secret shown once** + rotate, and `/api/apilogs`
  filtered/paginated feed (by key/model/status/range). Gated by `apikeys.*` / `logs.view`.
- **React** — API Keys page (table, create/edit modal, scopes/limits/allowlists, one-time
  secret reveal with copy, rotate, disable) and API Logs page (filterable, auto-refreshing
  table with status tags).

### Verified
- End-to-end: key create (secret once, no hash leak), gateway 401 (missing/bad creds),
  **scope 403**, **allowed-model 403**, **rate-limit 429** (5/min), 503 + failover when no node
  hosts the model, and every call written to `api_logs` (visible in the UI feed).

## [0.5.0] — 2026-06-29 — Phase 5: Monitoring + Dashboard

### Added
- **Schema** — `system_metrics`, `gpu_metrics`, `usage_statistics` rollup tables (populated by
  the metrics scraper; reserved for Prometheus-fed history + analytics).
- **MonitoringService** — DB-derived dashboard `stats()` (servers/online, models/active,
  requests, tokens, avg latency, users/active, error rate) and `charts()` (requests-per-hour,
  tokens-per-day prompt/completion, model usage, server health). Live per-node `nodeMetrics()`
  (CPU/RAM/disk/GPU) via **Prometheus instant queries** — all null-safe, flagged
  `available:false` and `prometheus:false` when unreachable.
- **API** — `/api/dashboard[/stats|/charts]`, `/api/metrics`, `/api/health`,
  `/api/metrics/refresh` (re-probe all nodes). Gated by `dashboard.view` / `monitoring.view`.
- **React** — live **Dashboard** (8 real stat cards + 4 recharts: requests/hour line,
  tokens/day stacked bar, model-usage bar, server-health bars; 30s auto-refresh) and a
  **Monitoring** page (per-node CPU/RAM/disk/GPU dashboard gauges, Prometheus-status banner,
  graceful "n/a" + exporter notice, re-check button, 15s refresh).

### Verified
- Dashboard shows **real DB data** end-to-end (seeded chat turns → 2 requests, 232 tokens,
  1.48s avg; charts populated). Monitoring degrades gracefully with Prometheus offline. Metrics
  fill in once Prometheus + node_exporter are provisioned on the server.

## [0.4.0] — 2026-06-28 — Phase 4: Chat Playground (streaming)

### Added
- **Schema** — `chat_sessions` (user/title/model/server/system_prompt) and `chat_messages`
  (role/content/model/token stats), cascade-deleted with their session.
- **OllamaService** — streaming `chat()` and `generate()` convenience wrappers over `stream()`.
- **Chat API** — `/api/chat/sessions` CRUD (rename/delete), and a streaming `POST /api/chat`
  that persists the user turn, folds in the model's saved system prompt + options
  (`ModelConfigModel::ollamaOptions()`), proxies Ollama `/api/chat` as NDJSON (meta → delta →
  done lines), and persists the assistant turn with token/duration stats. Plus one-shot
  `POST /api/generate`. All gated by `chat.use`; sessions are per-user (ownership-checked).
- **React Chat Playground** — conversation sidebar (new/load/rename/delete), streaming thread
  with **markdown + syntax-highlighted code** (`Markdown` component via react-markdown +
  react-syntax-highlighter), model picker (model · node · status), token/latency footer,
  Stop, Regenerate, and Export-to-JSON.

### Verified
- Full UI round-trip: send → fetch/NDJSON stream → meta (auto session create) → assistant
  bubble updates → session persists in sidebar; graceful ⚠️ rendering of the offline-node
  error (token streaming uses the identical delta path). Session ownership + `chat.use` RBAC
  enforced (viewer → 403).

## [0.3.0] — 2026-06-28 — Phase 3: Model Manager + Model Config

### Added
- **OllamaService streaming** — `pull()` (NDJSON progress via curl `WRITEFUNCTION`, or
  non-streaming), `load()`/`unload()` (keep_alive -1/0), and a reusable `stream()` helper.
- **ModelService** — reconciles the `models` table with each node's `/api/tags`
  (upsert + prune vanished models); `syncServer`/`syncAll`.
- **Schema** — `models` (per-node installed model: family/params/quant/size/digest/status/default)
  and `model_configs` (per-model generation params, keyed by model name).
- **Model Manager API** under `/api/models` — list (node-joined), sync, **streaming pull**,
  delete, load/unload, set-default, and get/save per-model config. `ModelConfigModel::ollamaOptions()`
  builds the Ollama `options`/`system`/`keep_alive` payload for the Phase 4 chat proxy.
- **React** — Models page (table: params, size, node status, default tag, per-row config/load/
  unload/default/delete), **Pull Model dialog** with live NDJSON progress bar + popular-model
  quick-picks (reads the stream via fetch + ReadableStream since EventSource can't send the
  Bearer token), and a full **Model Config modal** (temperature slider, top_p/k, penalties,
  context, max tokens, keep-alive, seed/threads/GPU layers, stop sequences, system prompt).

### Verified
- Config round-trip (save via API → DB → reload in modal), set-default, node-joined list,
  graceful 502/NDJSON-error on the offline node, and **RBAC with a real `viewer` account**
  (GET config 200, save config 403).

### Notes
- Used `ModelModel::builder()->update()` for the bulk default-reset to avoid the
  `Model::set()/update()` collision.

## [0.2.0] — 2026-06-28 — Phase 2: Server Manager + Ollama core

### Added
- **OllamaService** (`app/Services/OllamaService.php`) — HTTP client for a node's Ollama API
  (`version`, `tags`, `ps`, `show`, `delete`) plus a `probe()` that returns reachability,
  latency, and model counts in one call.
- **ServerService** — registers nodes, runs health probes, derives a 0–100 health score
  (latency-penalised), persists status onto the server row, and appends a `server_health`
  time-series record per check.
- **Schema** — `servers` (specs, api_url, token, status, health_score, heartbeat) and
  `server_health` (time-series probes).
- **Server Manager API** under `/api/servers` — CRUD, `/{id}/health`, `/{id}/models`, and
  `/{id}/(restart|shutdown|update)` (501 until the node control agent in Phase 10).
  Permission-gated via new `BaseApiController::can()/requirePermission()` (queries the role's
  permission set; admins bypass). Node auth tokens never leak to the API surface.
- **React** — Servers list (antd Table, add/edit modal, health-check + delete actions,
  status badges, relative "last seen") and Server Details (overview, hardware specs, health-history
  line chart via recharts, installed-models list with graceful offline state).
- `lib/datetime.ts` (naive-UTC-safe formatting) and `StatusBadge`/`HealthScore` components.

### Fixed
- TINYINT-as-string gotcha: MySQL returns `is_local` as `"0"` (truthy in JS) — coerce with
  `Number(x) === 1` before boolean display.

## [0.1.0] — 2026-06-28 — Phase 1: Scaffold + Auth

### Added
- **CI4 4.7 backend** (`/Applications/MAMP/htdocs/ollamahub`) with a clean standard
  layout (`Controllers/Api`, `Services`, `Models`, `Database/Migrations|Seeds`, `Filters`).
- **JWT auth** — `JwtService` (HMAC-SHA256, access + refresh), `JwtAuthFilter` (Bearer +
  coarse role gating), `BaseApiController` with the `{status,message,data}` envelope.
- **Auth API** — `POST /api/auth/login`, `POST /api/auth/refresh`, `GET /api/auth/profile`,
  `POST /api/auth/logout`, plus `GET /api/ping` liveness probe.
- **RBAC schema + seed** — `users`, `roles`, `permissions`, `role_permissions`; six default
  roles (super_admin, admin, developer, support, customer, viewer) with a full permission
  matrix; Super Admin user `admin@ollamahub.local`.
- **React 18 + Vite + TS SPA** (`react-app/`, served at `/app/`) — JWT axios client with
  silent refresh-on-401, Zustand auth store, antd + Tailwind UI kit, dark sidebar admin
  layout with permission-gated nav, Login page, Dashboard shell, route placeholders for all
  modules.

### Notes
- Target server `40.160.57.17` assessed: bare Ubuntu 24.04, 8-core Xeon, 31 GiB RAM,
  **no compute GPU** — will run Ollama CPU-only as node 1 (confirmed with user).
