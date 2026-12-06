# WorkSuite AI Studio operations runbook

Production: `https://aistudio.livezentech.com`, app in `/var/www/ollamahub`, database `ollamahub`.

## Deploy

From your machine, in the repository:

```bash
bash deploy/rsync-deploy.sh
```

It builds the frontend, **backs up the database on the server first**
(`/var/backups/aistudio/predeploy-*.sql.gz`, last 10 kept), syncs the code, runs `composer install`,
`php spark migrate --all`, clears the cache, restarts the queue worker and PHP-FPM, then pings
`/api/ping` (3 tries; a failure exits non-zero and prints the pre-deploy backup). It never deletes server-only files: `.env`, `writable/`, `public/node/downloads/`
(desktop installers) and `public/uploads/`.

Override the target with `DEPLOY_HOST`, `DEPLOY_DIR`, `DEPLOY_URL`.

If a step fails, the script prints the backup to restore from (next section).

## Backups

- **Nightly:** `deploy/backup-db.sh` runs from root's crontab at 03:17 and keeps 14 days in
  `/var/backups/aistudio`. Log: `/var/log/aistudio-backup.log`.
- **Off the server:** a backup on the same disk does not survive losing the server. Add
  `BACKUP_RSYNC_TARGET=backup@other-host:/srv/aistudio/` to the cron line (`sudo crontab -e`) and give
  root an SSH key that can write there.
- **In the app:** Storage → Backups also runs backups and can restore (Super Admin only).

- **Restore test:** `deploy/verify-backup.sh` runs from root's crontab on Sundays at 05:23. It restores
  the newest nightly dump into `ollamahub_restore_check`, checks `users`, `roles` and `settings` have
  rows, drops it, and feeds the `BackupRestoreStale` alert (> 8 days). Log: `/var/log/aistudio-backup.log`.
  Run it by hand: `sudo bash /var/www/ollamahub/deploy/verify-backup.sh`.

Check the latest backup: `sudo ls -lt /var/backups/aistudio | head` (the directory is root-only, 0700).

## Restore the database

```bash
cd /var/www/ollamahub
sudo systemctl stop ollamahub-queue
# Safety copy of the current state first
sudo APP_DIR=$PWD bash deploy/backup-db.sh
# Restore (replace the file name)
sudo gunzip -c /var/backups/aistudio/predeploy-YYYYMMDD-HHMMSS.sql.gz | sudo mysql ollamahub
sudo systemctl start ollamahub-queue
```

To roll the code back as well, check out the previous release locally and run the deploy script again
(it migrates forward only; a restored database already has the older schema).

## One-time steps for the existing server (from the security audit)

Do these once on the current production server.

1. **JWT secret.** The app now refuses to start in production without a real `JWT_SECRET`.
   Check `/var/www/ollamahub/.env` has `JWT_SECRET` set to a random value of 32+ characters before
   deploying. If it was missing (the old code silently used a public default), set one with
   `openssl rand -hex 32`. Everyone will need to sign in again, and users with an authenticator app
   must set it up again, because its secrets are encrypted with a key derived from `JWT_SECRET`.
2. **Migrate.** The deploy runs it: adds `users.token_version` (sessions can now be revoked) and
   renames the default site/sender name. After this deploy every existing session is still valid;
   signing out now ends a user's sessions on all devices.
3. **nginx.** Copy the security headers and the sign-in rate limit, then reload:
   ```bash
   sudo cp deploy/nginx-security-headers.conf /etc/nginx/snippets/aistudio-security.conf
   echo 'limit_req_zone $binary_remote_addr zone=aistudio_auth:10m rate=30r/m;' | sudo tee /etc/nginx/conf.d/aistudio-ratelimit.conf
   ```
   Then merge `deploy/nginx-ollamahub.conf` into the live vhost, keeping its `listen 443 ssl` and
   certificate lines (added by certbot), and run `sudo nginx -t && sudo systemctl reload nginx`.
4. **Tighten database privileges:**
   ```sql
   REVOKE ALL PRIVILEGES ON ollamahub.* FROM 'ollamahub'@'localhost';
   GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX, DROP, REFERENCES, LOCK TABLES,
         CREATE TEMPORARY TABLES ON ollamahub.* TO 'ollamahub'@'localhost';
   FLUSH PRIVILEGES;
   ```
5. **Nightly backup and firewall** (if the server predates them):
   ```bash
   ( sudo crontab -l 2>/dev/null | grep -v 'deploy/backup-db.sh' ; echo "17 3 * * * APP_DIR=/var/www/ollamahub bash /var/www/ollamahub/deploy/backup-db.sh >> /var/log/aistudio-backup.log 2>&1" ) | sudo crontab -
   sudo ufw allow OpenSSH && sudo ufw allow 'Nginx Full' && sudo ufw --force enable
   ```

6. **Service sandboxing, alerts and log cleanup** (second audit round):
   ```bash
   cd /var/www/ollamahub
   sudo cp deploy/ollamahub-queue.service /etc/systemd/system/
   sudo cp deploy/aistudio-asr.service /etc/systemd/system/
   sudo cp deploy/ml/aistudio-ml.service /etc/systemd/system/
   sudo systemctl daemon-reload && sudo systemctl restart ollamahub-queue aistudio-asr aistudio-ml
   sudo cp deploy/prometheus-alerts.yml /etc/prometheus/aistudio-alerts.yml
   sed "s/__DOMAIN__/aistudio.livezentech.com/" deploy/prometheus-ollamahub.yml | sudo tee /etc/prometheus/prometheus.yml >/dev/null
   sudo systemctl restart prometheus
   ( sudo crontab -l 2>/dev/null | grep -v 'writable/logs' ; echo "41 4 * * * find /var/www/ollamahub/writable/logs -name 'log-*.log' -mtime +30 -delete" ) | sudo crontab -
   ```
   Check each service is still `active` with `systemctl status`. If one fails because it writes
   somewhere the sandbox now protects, add that directory as `ReadWritePaths=` in its unit.
   Alerts appear on Prometheus' `/alerts` page; add an Alertmanager to receive them by email or Slack.

7. **Scheduler as www-data** (1.28.1): the per-minute `spark schedule:run` cron must run as the
   owner of `writable/`, not as `ubuntu`:
   ```bash
   crontab -l 2>/dev/null | grep -v 'spark schedule:run' | crontab -   # as ubuntu: drop the old entry
   ( sudo crontab -u www-data -l 2>/dev/null | grep -v 'spark schedule:run' ; echo "* * * * * cd /var/www/ollamahub && php8.3 spark schedule:run >> /var/www/ollamahub/writable/logs/schedule.log 2>&1" ) | sudo crontab -u www-data -
   ```

8. **nginx hardening, compression, restore tests and outside monitoring** (third audit round):
   ```bash
   cd /var/www/ollamahub
   # nginx: only /index.php reaches PHP-FPM (any other *.php is 404) and gzip for text/JSON/SVG.
   # Merge the `location = /index.php`, `location ~ \.php$ { return 404; }` and gzip lines of
   # deploy/nginx-ollamahub.conf into the live vhost (keep certbot's 443/certificate lines), then:
   sudo nginx -t && sudo systemctl reload nginx
   curl -sI https://aistudio.livezentech.com/x.php | head -1                    # 404
   curl -s -o /dev/null -w '%{http_code}\n' https://aistudio.livezentech.com/api/ping   # 200
   # Weekly restore test (root's crontab)
   ( sudo crontab -l 2>/dev/null | grep -v 'deploy/verify-backup.sh' ; echo "23 5 * * 0 APP_DIR=/var/www/ollamahub bash /var/www/ollamahub/deploy/verify-backup.sh >> /var/log/aistudio-backup.log 2>&1" ) | sudo crontab -
   sudo APP_DIR=/var/www/ollamahub bash deploy/verify-backup.sh                  # first run now
   # Blackbox probe of /api/ping + systemd unit states + new alerts
   sudo apt-get install -y prometheus-blackbox-exporter
   echo 'ARGS="--collector.systemd --collector.systemd.unit-include=(ollamahub-queue|aistudio-asr|aistudio-ml|php8.3-fpm|nginx|mysql)\.service"' | sudo tee /etc/default/prometheus-node-exporter
   sed "s/__DOMAIN__/aistudio.livezentech.com/" deploy/prometheus-ollamahub.yml | sudo tee /etc/prometheus/prometheus.yml >/dev/null
   sudo cp deploy/prometheus-alerts.yml /etc/prometheus/aistudio-alerts.yml
   sudo systemctl enable --now prometheus-blackbox-exporter
   sudo systemctl restart prometheus prometheus-node-exporter
   ```
   Check on Prometheus' `/targets` that `blackbox-site` is up and `/alerts` lists `SiteDown`,
   `ServiceDown` and `BackupRestoreStale`.

   **Remaining: Alertmanager.** Alerts are only visible on `/alerts` until an Alertmanager routes
   them. Install `prometheus-alertmanager`, configure a receiver in `/etc/prometheus/alertmanager.yml`
   with the owner's email (SMTP host and credentials) or Slack webhook, and add to prometheus.yml:
   `alerting: { alertmanagers: [ { static_configs: [ { targets: ['127.0.0.1:9093'] } ] } ] }`.
   Note the blackbox probe runs on the same server, so it catches nginx/PHP/TLS failures but not a
   whole-server outage; an external uptime check covers that.

9. **Queue unit, backup directory, MCP gateway** (fourth audit round; all commands are safe to re-run):
   ```bash
   cd /var/www/ollamahub
   # Queue worker: absolute php path, and failed runs are logged (journalctl -u ollamahub-queue)
   # instead of disappearing silently; the 5 s polling loop stays.
   sudo cp deploy/ollamahub-queue.service /etc/systemd/system/ollamahub-queue.service
   sudo systemctl daemon-reload && sudo systemctl restart ollamahub-queue
   systemctl status ollamahub-queue --no-pager | head -5
   # Backups: root-owned and root-only, for both nightly and pre-deploy dumps (deploys no longer chown it).
   sudo install -d -m 700 /var/backups/aistudio
   sudo chown -R root:root /var/backups/aistudio && sudo chmod 700 /var/backups/aistudio
   sudo ls -ld /var/backups/aistudio                                           # drwx------ root root
   ```
   If the MCP gateway (`mcp-server/`, HTTP mode) is deployed: rebuild it (`npm ci && npm run build`)
   and restart it. It now listens on `HOST` (default `127.0.0.1`; nginx proxies to
   `127.0.0.1:8787`, so leave it unset), allows 120 requests/minute per client IP on `/mcp` and 20
   failed sign-ins per 15 minutes per IP. Behind nginx, set `TRUST_PROXY=loopback` in its `.env` so
   limits apply per real client instead of to nginx as a whole. Check: `ss -ltnp | grep 8787`
   shows `127.0.0.1:8787`.

### Later

- **ASR service location.** `aistudio-asr.service` runs as `ubuntu` from `/home/ubuntu/sinhala-build`.
  When convenient, move it to `/opt/aistudio-asr` owned by a dedicated system user
  (`sudo useradd --system --home /opt/aistudio-asr aistudio-asr`), recreate the venv there, point
  `User=`, `ExecStart=` and `ReadWritePaths=` at it and set `ProtectHome=true`. Not done yet so the
  live paths keep working.

## Security behaviour to know

- **Sign-in rate limits:** 5 attempts per account and 30 per IP per minute (HTTP 429), plus nginx
  damping on `/api/auth/login`.
- **Sessions:** signing out, a password change, a role or status change, or "reset sign-in methods"
  revokes the user's tokens at once. Suspended users and role changes take effect on the next request.
- **Uploads:** dataset imports accept jsonl/json/csv/tsv/txt (UTF-8, up to 200 MB; 100 MB in My
  Workspace), speech datasets a zip up to 4 GB, knowledge documents text formats up to 20 MB.
- **Audit log:** besides every change, it records downloads and exports and every sign-in attempt
  (the email tried, never the password). A failed audit write is logged to `writable/logs`.
- **Administration ceiling:** outside super admin, nobody can assign, edit or delete a user or role
  with more access than their own, change their own role, or grant permissions they lack. The last
  active super admin cannot be demoted or suspended. Database backups are super-admin only.
- **Server URLs:** node and provider URLs may be loopback or private (normal for Ollama nodes) but not
  link-local or cloud metadata addresses (e.g. `169.254.169.254`).

## WorkSuite Cloud sign-in (staff SSO, Phase B)

Client `staff-aistudio`. Settings live in `/var/www/ollamahub/.env` (read on every request; reloading PHP-FPM
is harmless). Deploying a release changes nothing until one of these lines changes.

| Setting | Default | What it does |
|---|---|---|
| `WSC_OIDC_ISSUER` | unchanged (`https://account.worksuitecloud.com/oauth`) | The move switch. `https://auth.worksuitecloud.com` after the move. Endpoints come from `<issuer>/.well-known/openid-configuration`; a sign-in finishes under the issuer it started with. |
| `WSC_OIDC_ACCEPTED_ISSUERS` | both WorkSuite issuers | Issuers accepted on provisioning events (`POST /api/auth/wsc/provision`, always signed by the account issuer) and back-channel logout tokens. |
| `WSC_SSO_POLICY` | `oneauth_optional` | `local`: no button, no auto sign-in, start/callback refuse. `oneauth_optional`: today. `oneauth_preferred`: the button leads, password behind "Use a password instead" (`?local=1` shows it). `oneauth_required`: the server refuses password and passkey sign-in (403) for every staff account except `WSC_SSO_BREAKGLASS`; `/login` shows the password form only behind "Emergency administrator sign-in". Unknown values mean `oneauth_optional` (logged). |
| `WSC_SSO_BREAKGLASS` | empty | **The one emergency admin path.** Staff emails that keep password (+2FA) sign-in under `oneauth_required`; off while empty; every use audited (`wsc break-glass local sign-in`). Never-linked staff do not keep it: they sign in with WorkSuite ID, which links them. |

AI Studio has no `APP_LOCAL_2FA`: a WorkSuite Cloud sign-in never asks for AI Studio's own authenticator code.

**Back-channel logout:** `POST https://aistudio.worksuitecloud.com/api/auth/wsc/backchannel-logout` (form field
`logout_token`). It ends the AI Studio sessions made by that WorkSuite Cloud sign-in (`sid`), or with no `sid`
every WorkSuite Cloud session of that admin. Password and passkey sessions are never touched. Inert until the
URI is registered in OneAuth (`npm run sso:phase-b -- register --client staff-aistudio --uri <url>`).

**Move:** back up `.env` to `.env.bak-pre-auth-<yyyymmdd>`, set `WSC_OIDC_ISSUER=https://auth.worksuitecloud.com`,
reload PHP-FPM, sign in once. **Rollback:** restore the line from the backup (and reload).

**Launcher sign-in** (OIDC Core §4, third-party-initiated login; worksuite-cloud docs/sso-launcher-login.md):
`GET https://aistudio.worksuitecloud.com/api/auth/wsc/start?iss=<issuer>&target_link_uri=<url>[&login_hint=<email>]`
is the `initiate_login_uri` of `staff-aistudio`. With `iss` present the route
- refuses an `iss` that is not `WSC_OIDC_ISSUER` or in `WSC_OIDC_ACCEPTED_ISSUERS` (sign-in page: "That sign-in link is
  not for this app"), and otherwise signs in at the configured issuer;
- follows `target_link_uri` only on AI Studio's own origin (the origin of `WSC_OIDC_REDIRECT_URI`) or as a `/path`;
  anything else is dropped and the sign-in lands on `/`;
- passes `login_hint` on, and never uses `prompt=none`.

Without `iss` the route is as before. No setting: the launcher sends these links only once OneAuth's
`LAUNCHER_LOGIN_INITIATION=1` is on. A refused or denied sign-in shows its message and the sign-in page does not try
the automatic silent sign-in on top of it.

## Continue with WorkSuite ID (customers, SSO Phase C)

Contract: worksuite-cloud `docs/sso-phase-c-customer-apps.md`. Client `customer-aistudio` (audience `customer`,
first-party, PKCE required), separate from `staff-aistudio`. Deploying the release changes nothing: no client is
configured and the switch defaults to `local`. Only accounts with the role `customer` are governed; staff keep
`WSC_SSO_POLICY` above.

| Setting | Default | What it does |
|---|---|---|
| `WSC_CUSTOMER_OIDC_ISSUER` | `https://auth.worksuitecloud.com` | Endpoints from its discovery document. The id_token's `iss` must be the issuer the sign-in started under. |
| `WSC_CUSTOMER_OIDC_CLIENT_ID` / `_CLIENT_SECRET` / `_REDIRECT_URI` | unset | All three set, or customer sign-in is off. The secret comes from the file `register` wrote. |
| `AISTUDIO_ONEAUTH_CUSTOMERS` | `local` | `local`: no button; start, callback and link routes refused. `oneauth_optional` / `oneauth_preferred`: "Continue with WorkSuite ID" and "Create a WorkSuite ID" on `/login`, passwords keep working. `oneauth_required`: password and passkey sign-in (and their two-step) refused (403) for every customer account (never-linked ones continue with WorkSuite ID and prove the account once in the link step). `optional`, `preferred`, `required` work too; unknown values mean `local` (logged). AI Studio has no self-service password reset or sign-up, so there is nothing else to turn off. |
| `AISTUDIO_ONEAUTH_BREAKGLASS` | retired | Ignored (a warning is logged). Customers have no break-glass; the one emergency path is `WSC_SSO_BREAKGLASS`. |
| `WSC_OIDC_ACCEPTED_ISSUERS` | both WorkSuite issuers | The existing setting: issuers accepted on customer logout tokens too. |

URIs (OneAuth checklist row `customer-aistudio`):
- redirect `https://aistudio.worksuitecloud.com/api/auth/wsc/customer/callback`
- back-channel logout `https://aistudio.worksuitecloud.com/api/auth/wsc/customer/backchannel-logout`
- post-logout `https://aistudio.worksuitecloud.com/login?signed_out=1` (AI Studio does not start an RP-initiated
  logout itself; the sign-in page shows "You are signed out" there and does not try the silent staff sign-in)

**Linking** is by verified email and never merges two accounts: a customer linked to the subject signs in; an
unknown address gets a new active `customer` account with no usable password (`!wsc`), linked; an unlinked customer
account with the same address is not signed in but sent to `/login/link`, where one proof links it: its password
(plus its authenticator or recovery code when two-step is on; the attempts share the sign-in throttles), or a
one-time link mailed to the account (1 hour, single use, 3 an hour). A mailed link opened in another browser links
but does not sign that browser in. A staff address, a `staff:` subject, an account linked to another WorkSuite ID
or a removed account is refused. Every outcome is in the audit log as `wsc customer …`.

The mailed link uses the SMTP settings in Settings → SMTP (the notification emails' settings), or CodeIgniter's
`email.*` settings when no SMTP host is set. Without a sender address the "email me a link" proof answers 503 and
the password proof still works.

**Sessions** are AI Studio's refresh token: 14 days from sign-in, not extended by use (inside OneAuth's 14 days
idle / 30 days), access tokens 1 hour. A WorkSuite ID session's tokens carry `wsc_client=customer` and the
id_token's `sid` and `iss`.

**Back-channel logout:** `POST /api/auth/wsc/customer/backchannel-logout` (form field `logout_token`): RS256 against
its `iss`'s JWKS, `iss` accepted, `aud` = `customer-aistudio`, `iat` within 5 minutes, `exp` not passed, the
logout event, no `nonce`, `sub` or `sid`, an unseen `jti`. `sid` ends that sign-in's customer sessions; only
`sub` ends every WorkSuite ID session of that customer. Staff sessions are never touched (and staff logout tokens
never end customer sessions). `200` with `no-store`, or `400 {"error":"invalid_request"}`; `404` while the client
is not configured. It works under every `AISTUDIO_ONEAUTH_CUSTOMERS` value, so a rollback keeps single logout.

**Rollout** (each step in order; `oneauth_preferred` and `oneauth_required` only with the owner's written OK):
1. Deploy worksuite-cloud with the `customer-aistudio` checklist row (a separate worksuite-cloud PR adds it).
2. Deploy this release (`spark migrate` adds `wsc_ended_sessions.client`). Nothing changes.
3. On OneAuth: `cd /opt/wscloud-api && npm run sso:phase-c -- register --client customer-aistudio --secret-file /root/wsc-customer-secrets/customer-aistudio`
   (the directory must exist with mode 0700 and the file must not).
4. On 40.160.59.57: back up `/var/www/ollamahub/.env` as `.env.bak-pre-auth-<yyyymmdd>`; add
   `WSC_CUSTOMER_OIDC_CLIENT_ID = customer-aistudio`, the secret from the file, and
   `WSC_CUSTOMER_OIDC_REDIRECT_URI = https://aistudio.worksuitecloud.com/api/auth/wsc/customer/callback`; set
   `AISTUDIO_ONEAUTH_CUSTOMERS = oneauth_optional`; reload PHP-FPM; continue with WorkSuite ID once and sign out
   once.
5. Check `npm run sso:phase-c -- status` on OneAuth: `customer-aistudio` in use with `gateReached: true`.

**Rollback:** `AISTUDIO_ONEAUTH_CUSTOMERS = local` and reload PHP-FPM; then, if wanted,
`npm run sso:phase-c -- unregister --client customer-aistudio`. Accounts created or linked stay; created ones have
no password (an administrator sets one in Users if needed).

## Health checks

- `GET /api/ping`: public liveness.
- `GET /api/health` (signed in): database, nodes, queue and storage.
- Queue worker: `systemctl status ollamahub-queue`, logs in `writable/logs/`.
