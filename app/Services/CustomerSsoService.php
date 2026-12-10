<?php

namespace App\Services;

use App\Controllers\Api\WscAuthController;
use App\Filters\AuditFilter;
use CodeIgniter\Database\BaseConnection;
use RuntimeException;

/**
 * SSO Phase C: "Continue with WorkSuite ID" for AI Studio customers (role `customer`), following
 * docs/sso-phase-c-customer-apps.md in worksuite-cloud. Staff keep "Sign in with WorkSuite Cloud" (Phase B,
 * WscAuthController, WSC_SSO_POLICY); the two clients, their sessions and their logout tokens never mix.
 *
 *   WSC_CUSTOMER_OIDC_*          the customer client (WscOidcService::customerFromEnv); unset = off
 *   AISTUDIO_ONEAUTH_CUSTOMERS   local (default) | oneauth_optional | oneauth_preferred | oneauth_required
 *                                (optional / preferred / required are accepted too); `local` refuses the start,
 *                                callback and link routes
 *   (no customer break-glass: the app's one emergency path is the staff WSC_SSO_BREAKGLASS; the retired
 *    AISTUDIO_ONEAUTH_BREAKGLASS is ignored with a warning)
 *
 * Authorization code + PKCE S256 + nonce + a single-use state bound to the browser (cookie), scopes
 * `openid profile email`, `prompt=create` for sign-up. The verified id_token's verified email then finds the
 * account, never merging two:
 *
 *   1. a customer account linked to the subject (users.wsc_sub)  -> signed in
 *   2. no account with that email                                 -> a new active customer account, linked,
 *                                                                    with no usable password (marker `!wsc`)
 *   3. an unlinked customer account with that email               -> NOT signed in: a pending link (this
 *      browser, 60 minutes) that needs one proof: the account's password (+ its TOTP code when it has one;
 *      attempts share the sign-in throttles), or a one-time link mailed to the account's address (1 hour,
 *      single use, 3 an hour). A link opened in another browser links but does not sign that browser in.
 *   4. a staff account with that email, an account linked to another subject, a `staff:` subject, a removed
 *      account                                                        -> refused
 *
 * Every outcome (created, pending, linked, refused, signed in) is written to the audit log.
 */
class CustomerSsoService
{
    public const ROLE         = 'customer';
    public const STATE_COOKIE = 'aistudio_wscc';
    public const LINK_COOKIE  = 'aistudio_wscc_link';
    public const COOKIE_PATH  = '/api/auth/wsc/customer';
    public const STATE_TTL    = 600;
    public const LINK_TTL     = 3600;
    public const PROOF_TTL    = 3600;
    /** password_hash of an account made through WorkSuite ID: never matches any password. */
    public const NO_PASSWORD  = '!wsc';

    public const REQUIRED_MESSAGE = 'Continue with WorkSuite ID. Password sign-in is turned off for this account.';

    /** @var callable(string $to, string $subject, string $body): bool */
    private $mailer;

    public function __construct(
        private readonly WscOidcService $oidc,
        private readonly string $policySetting = '',
        /** Retired (AISTUDIO_ONEAUTH_BREAKGLASS): accepted for old callers, never used. */
        string $breakGlassSetting = '',
        ?callable $mailer = null,
        private ?BaseConnection $db = null,
    ) {
        $this->mailer = $mailer ?? [self::class, 'smtpMail'];
    }

    public static function fromEnv(): self
    {
        if (trim((string) env('AISTUDIO_ONEAUTH_BREAKGLASS', '')) !== '') {
            log_message('warning', 'AISTUDIO_ONEAUTH_BREAKGLASS is retired and ignored; the one emergency path is WSC_SSO_BREAKGLASS (staff).');
        }
        return new self(WscOidcService::customerFromEnv(), (string) env('AISTUDIO_ONEAUTH_CUSTOMERS', ''));
    }

    /** @return array{token: string, exp: int}|null the verified at+jwt of this request's exchange (kept server-side) */
    public function lastAccessToken(): ?array { return $this->oidc->lastAccessToken(); }

    private function db(): BaseConnection
    {
        return $this->db ??= \Config\Database::connect();
    }

    // ---- Switches ---------------------------------------------------------------------------------------

    /** The customer client is configured (client id, secret and redirect URI set). */
    public function configured(): bool { return $this->oidc->enabled(); }

    public function oidc(): WscOidcService { return $this->oidc; }

    /** AISTUDIO_ONEAUTH_CUSTOMERS as it applies now: `local` without the customer client, unset, or unknown. */
    public function policy(): string
    {
        if (! $this->configured()) return 'local';
        $v = strtolower(trim($this->policySetting));
        if ($v === '' || $v === 'off' || $v === 'local') return 'local';
        if (in_array($v, ['optional', 'preferred', 'required'], true)) $v = 'oneauth_' . $v;
        if (! in_array($v, WscOidcService::POLICIES, true)) {
            log_message('warning', 'AISTUDIO_ONEAUTH_CUSTOMERS "{v}" is not known; using local.', ['v' => $v]);
            return 'local';
        }
        return $v;
    }

    /** "Continue with WorkSuite ID" (button, start, callback and link routes) is on. */
    public function enabled(): bool { return $this->policy() !== 'local'; }

    /**
     * Under oneauth_required: password sign-in (and its two-step), passkeys, password resets and sign-up are
     * refused for every customer account; a never-linked customer continues with WorkSuite ID and proves the
     * local account once in the link step. No customer break-glass: the app's one emergency path is the
     * staff WSC_SSO_BREAKGLASS. Staff accounts are never governed here (WSC_SSO_POLICY is theirs).
     */
    public function refusesLocalSignIn(array $user): bool
    {
        return $this->policy() === 'oneauth_required' && $this->isCustomer($user);
    }

    /** The account's role is `customer` (a user row with role_id, or with the role slug in `role`). */
    public function isCustomer(array $user): bool
    {
        if (isset($user['role']) && is_string($user['role'])) return $user['role'] === self::ROLE;
        $id = (int) ($user['role_id'] ?? 0);
        return $id > 0 && $this->db()->table('roles')->select('name')->where('id', $id)->get()->getRow('name') === self::ROLE;
    }

    /** Same-site SPA paths only; never back to the sign-in pages. */
    public static function safeNext(?string $next): string
    {
        $next = WscAuthController::safePath((string) $next);
        if (strlen($next) > 2048 || preg_match('/[\x00-\x1f]/', $next) || str_starts_with($next, '/login') || str_starts_with($next, '/api/')) return '/';
        return $next;
    }

    // ---- The flow -----------------------------------------------------------------------------------------

    /**
     * @param bool $signup OneAuth opens "create a WorkSuite ID" (prompt=create)
     *
     * @return array{url: string, state: string}
     */
    public function start(?string $next, bool $signup = false, ?string $loginHint = null): array
    {
        [$verifier, $challenge] = WscOidcService::pkce();
        $state = WscOidcService::random();
        $nonce = WscOidcService::random();
        $hint  = strtolower(trim((string) $loginHint));
        $hint  = $hint !== '' && strlen($hint) <= 254 && filter_var($hint, FILTER_VALIDATE_EMAIL) ? $hint : null;
        try {
            $url = $this->oidc->authorizeUrl($state, $nonce, $challenge, false, $this->oidc->issuer(), $hint, $signup ? 'create' : null);
        } catch (RuntimeException $e) {
            throw new CustomerSsoException('unavailable', 'WorkSuite ID sign-in is unavailable right now. Try again later.', 503);
        }
        cache()->save(self::key('state', $state), [
            'issuer' => $this->oidc->issuer(), 'nonce' => $nonce, 'verifier' => $verifier,
            'next' => self::safeNext($next), 'expires' => time() + self::STATE_TTL,
        ], self::STATE_TTL);
        return ['url' => $url, 'state' => $state];
    }

    /**
     * The flow for $state, used up whatever happens; it must have been started in this browser ($cookie).
     *
     * @return array{issuer: string, nonce: string, verifier: string, next: string}
     */
    public function consumeState(string $state, string $cookie): array
    {
        $entry = $state !== '' && strlen($state) <= 100 ? cache(self::key('state', $state)) : null;
        if ($state !== '' && strlen($state) <= 100) cache()->delete(self::key('state', $state));
        if (! is_array($entry) || (int) ($entry['expires'] ?? 0) < time() || $cookie === '' || ! hash_equals($state, $cookie)) {
            throw new CustomerSsoException('state', 'This sign-in link has expired or was not started in this browser. Please try again.', 400);
        }
        return $entry;
    }

    /**
     * Exchange the code, verify the id_token and find the account (rules 1–4 above).
     *
     * @param array{issuer: string, nonce: string, verifier: string} $flow
     *
     * @return array{outcome: 'signin'|'created'|'link', user: array<string, mixed>, claims: array<string, mixed>}
     */
    public function complete(string $code, array $flow): array
    {
        if ($code === '') throw new CustomerSsoException('token', 'WorkSuite ID did not complete the sign-in. Please try again.', 400);
        // The id_token's iss must be the issuer this flow started under; a changed setting fails this one sign-in.
        if (($flow['issuer'] ?? '') !== $this->oidc->issuer()) {
            throw new CustomerSsoException('issuer_changed', 'WorkSuite ID sign-in changed while you were signing in. Please try again.', 400);
        }
        try {
            $claims = $this->oidc->exchange($code, (string) $flow['verifier'], (string) $flow['nonce'], (string) $flow['issuer']);
        } catch (RuntimeException $e) {
            log_message('notice', 'WorkSuite ID customer sign-in refused: {msg}', ['msg' => $e->getMessage()]);
            throw new CustomerSsoException('token', $e->getMessage(), 400);
        }
        $sub   = trim((string) ($claims['sub'] ?? ''));
        $email = strtolower(trim((string) ($claims['email'] ?? '')));
        if ($sub === '' || strlen($sub) > 191 || str_starts_with($sub, 'staff:')) {
            $this->audit('refused (staff_subject)', null, $email !== '' ? $email : null, 403);
            throw new CustomerSsoException('staff_subject', 'This is a WorkSuite staff account. Staff use the staff "Continue with WorkSuite ID" button.', 403);
        }
        if ($email === '' || strlen($email) > 191 || ! filter_var($email, FILTER_VALIDATE_EMAIL) || ($claims['email_verified'] ?? null) !== true) {
            $this->audit('refused (email_unverified)', null, $email !== '' ? $email : null, 403);
            throw new CustomerSsoException('email_unverified', 'Your WorkSuite ID has no verified email address. Verify it on WorkSuite ID, then try again.', 403);
        }

        // Rule 1: linked to this subject.
        $bySub = $this->db()->table('users')->where('wsc_sub', $sub)->get()->getRowArray();
        if ($bySub) {
            $this->assertCustomer($bySub, $email);
            return ['outcome' => 'signin', 'user' => $this->active($bySub), 'claims' => $claims];
        }

        $col     = 'LOWER(' . $this->db()->protectIdentifiers('email') . ') =';
        $byEmail = $this->db()->table('users')->where($col, $email)->get()->getRowArray(); // removed accounts too: emails are unique
        // Rule 2: nobody has this address: a new customer account, linked.
        if (! $byEmail) {
            return ['outcome' => 'created', 'user' => $this->create($sub, $email, (string) ($claims['name'] ?? '')), 'claims' => $claims];
        }
        // Rule 4: staff, removed, or linked to another WorkSuite ID.
        $this->assertCustomer($byEmail, $email);
        if (trim((string) ($byEmail['wsc_sub'] ?? '')) !== '') {
            $this->audit('refused (linked_elsewhere)', (int) $byEmail['id'], $email, 409);
            throw new CustomerSsoException('linked_elsewhere', 'This AI Studio account is already linked to another WorkSuite ID. Continue with that one, or sign in with your password.', 409);
        }
        // Rule 3: never merged; the caller holds a pending link that needs one proof.
        return ['outcome' => 'link', 'user' => $this->active($byEmail), 'claims' => $claims];
    }

    private function assertCustomer(array $user, string $email): void
    {
        if (! empty($user['deleted_at'])) {
            $this->audit('refused (removed_account)', (int) $user['id'], $email, 403);
            throw new CustomerSsoException('removed_account', 'This address belongs to an AI Studio account that was removed. Ask AI Studio support.', 403);
        }
        if (! $this->isCustomer($user)) {
            $this->audit('refused (staff_account)', (int) $user['id'], $email, 403);
            throw new CustomerSsoException('staff_account', 'This address belongs to an AI Studio staff account. Staff use "Sign in with WorkSuite Cloud" or their password.', 403);
        }
    }

    private function active(array $user): array
    {
        if (($user['status'] ?? '') !== 'active') {
            $this->audit('refused (suspended)', (int) $user['id'], (string) $user['email'], 403);
            throw new CustomerSsoException('suspended', 'Your AI Studio account is suspended. Ask AI Studio support.', 403);
        }
        return $user;
    }

    private function create(string $sub, string $email, string $name): array
    {
        $roleId = $this->db()->table('roles')->select('id')->where('name', self::ROLE)->get()->getRow('id');
        if (! $roleId) throw new CustomerSsoException('no_role', 'AI Studio has no customer role. Ask AI Studio support.', 500);
        $name = trim($name);
        $now  = date('Y-m-d H:i:s');
        $this->db()->table('users')->insert([
            'name' => mb_substr(mb_strlen($name) >= 2 ? $name : $email, 0, 120), 'email' => $email, 'role_id' => (int) $roleId,
            'status' => 'active', 'password_hash' => self::NO_PASSWORD, 'wsc_sub' => $sub, 'managed_by_wsc' => 0,
            'wsc_disabled' => 0, 'token_version' => 0, 'created_at' => $now, 'updated_at' => $now,
        ]);
        $id = (int) $this->db()->insertID();
        $this->audit('created', $id, $email);
        log_message('info', 'WorkSuite ID: customer account {id} created for a new subject.', ['id' => $id]);
        return $this->db()->table('users')->where('id', $id)->get()->getRowArray();
    }

    /**
     * The session-origin claims for a refresh token from this sign-in: marked as the customer client, with the
     * id_token's sid and iss, so only a customer logout token for that sign-in (or subject) ends it.
     */
    public static function sessionClaims(array $claims): array
    {
        return ['wsc' => 1, 'wsc_client' => 'customer', 'wsc_sid' => mb_substr((string) ($claims['sid'] ?? ''), 0, 191), 'wsc_iss' => mb_substr((string) ($claims['iss'] ?? ''), 0, 191)];
    }

    // ---- Pending links (rule 3) -------------------------------------------------------------------------

    /** Remember "this WorkSuite ID asks to link that account" for this browser; returns the cookie value. */
    public function holdLink(array $user, array $claims, string $next): string
    {
        $token = WscOidcService::random();
        cache()->save(self::key('link', $token), [
            'user_id' => (int) $user['id'], 'sub' => (string) $claims['sub'],
            'claims'  => array_intersect_key($claims, array_flip(['sub', 'sid', 'iss', 'acr', 'amr'])),
            'next'    => self::safeNext($next), 'expires' => time() + self::LINK_TTL,
        ], self::LINK_TTL);
        $this->audit('link pending', (int) $user['id'], (string) $user['email']);
        return $token;
    }

    /** @return array{user_id: int, sub: string, claims: array<string, mixed>, next: string}|null */
    public function pendingLink(string $token): ?array
    {
        if ($token === '' || strlen($token) > 100) return null;
        $e = cache(self::key('link', $token));
        return is_array($e) && (int) ($e['expires'] ?? 0) >= time() ? $e : null;
    }

    public function dropLink(string $token): void
    {
        if ($token !== '' && strlen($token) <= 100) cache()->delete(self::key('link', $token));
    }

    /** What the link page shows: the account's address and which proofs it can give. */
    public function linkInfo(array $pending): array
    {
        $user = $this->linkTarget((int) $pending['user_id']);
        return ['email' => $user['email'], 'has_password' => self::hasPassword($user), 'needs_code' => ! empty($user['totp_enabled_at'])];
    }

    /** Proof 1: the account's password, and its authenticator (or recovery) code when two-step is on. */
    public function provePassword(array $pending, string $password, string $code): array
    {
        $user     = $this->linkTarget((int) $pending['user_id']);
        $throttle = service('throttler');
        // The same buckets as a password sign-in: 5 a minute for this address, 5 code attempts a minute.
        if (! $throttle->check('auth-email-' . md5(strtolower(trim((string) $user['email']))), 5, MINUTE)) {
            throw new CustomerSsoException('throttled', 'Too many attempts. Wait a minute and try again.', 429);
        }
        if (! self::hasPassword($user) || ! password_verify($password, (string) $user['password_hash'])) {
            $this->audit('link failed (password)', (int) $user['id'], (string) $user['email'], 401);
            throw new CustomerSsoException('password', 'That password is not right.', 401);
        }
        if (! empty($user['totp_enabled_at'])) {
            if (! $throttle->check('auth-mfa-' . (int) $user['id'], 5, MINUTE)) {
                throw new CustomerSsoException('throttled', 'Too many attempts. Wait a minute and try again.', 429);
            }
            if (! (new TotpService())->check($user, $code)) {
                $this->audit('link failed (code)', (int) $user['id'], (string) $user['email'], 422);
                throw new CustomerSsoException('code', 'Enter the code from your authenticator app (or a recovery code).', 422);
            }
        }
        return $this->link($user, (string) $pending['sub'], 'password');
    }

    /** Proof 2, step 1: mail a one-time link (1 hour) to the account's own address. At most 3 an hour per account. */
    public function sendEmailProof(string $pendingToken, array $pending): void
    {
        $user = $this->linkTarget((int) $pending['user_id']);
        if (! service('throttler')->check('wscc-mail-' . md5(strtolower(trim((string) $user['email']))), 3, HOUR)) {
            throw new CustomerSsoException('throttled', 'We already sent you several links. Check your inbox, or wait an hour.', 429);
        }
        $proof  = WscOidcService::random();
        cache()->save(self::key('proof', $proof), ['pending' => $pendingToken, 'user_id' => (int) $user['id'], 'sub' => (string) $pending['sub'], 'expires' => time() + self::PROOF_TTL], self::PROOF_TTL);
        $name   = trim((string) ($user['name'] ?? '')) ?: 'there';
        $link   = $this->oidc->publicOrigin() . self::COOKIE_PATH . '/link/confirm?token=' . rawurlencode($proof);
        $sent   = false;
        try {
            $sent = (bool) ($this->mailer)(
                (string) $user['email'],
                'Link your WorkSuite ID to WorkSuite AI Studio',
                "Hello {$name},\n\nSomeone (hopefully you) continued with a WorkSuite ID that uses this address and asked to link it to your "
                . "WorkSuite AI Studio account ({$user['email']}). Open the link below to confirm. It works once and expires in one hour.\n\n{$link}\n\n"
                . "If this was not you, ignore this email: nothing is linked and your password keeps working.\n\n— WorkSuite AI Studio",
            );
        } catch (\Throwable $e) {
            log_message('error', 'WorkSuite ID link email failed: {msg}', ['msg' => $e->getMessage()]);
        }
        if (! $sent) {
            cache()->delete(self::key('proof', $proof));
            throw new CustomerSsoException('mail', 'We could not send the email right now. Use your password instead, or try again later.', 503);
        }
        $this->audit('link mailed', (int) $user['id'], (string) $user['email']);
    }

    /**
     * Proof 2, step 2: the mailed link. Links the account. Signs in only the browser that holds the pending
     * link ($browserPending, its cookie); another browser is linked only.
     *
     * @return array{user: array<string, mixed>, pending: array<string, mixed>|null, sameBrowser: bool}
     */
    public function confirmEmailProof(string $proof, string $browserPending): array
    {
        $ok = $proof !== '' && strlen($proof) <= 100;
        $e  = $ok ? cache(self::key('proof', $proof)) : null;
        if ($ok) cache()->delete(self::key('proof', $proof)); // single use
        if (! is_array($e) || (int) ($e['expires'] ?? 0) < time()) {
            throw new CustomerSsoException('proof', 'This link has expired or was already used. Continue with WorkSuite ID again.', 400);
        }
        $user    = $this->linkTarget((int) $e['user_id']);
        $pending = $this->pendingLink((string) $e['pending']);
        $same    = $pending !== null && $browserPending !== '' && hash_equals((string) $e['pending'], $browserPending);
        $linked  = $this->link($user, (string) $e['sub'], 'email');
        $this->dropLink((string) $e['pending']);
        return ['user' => $linked, 'pending' => $pending, 'sameBrowser' => $same];
    }

    /** The account a pending link points at: still an active, unlinked customer account. */
    private function linkTarget(int $id): array
    {
        $user = $this->db()->table('users')->where('id', $id)->where('deleted_at', null)->get()->getRowArray();
        if (! $user || ! $this->isCustomer($user) || trim((string) ($user['wsc_sub'] ?? '')) !== '') {
            throw new CustomerSsoException('link_gone', 'This link request is no longer valid. Continue with WorkSuite ID again.', 409);
        }
        return $this->active($user);
    }

    /** Write the link (users.wsc_sub), audited. Refuses a subject another account took meanwhile. */
    private function link(array $user, string $sub, string $proof): array
    {
        if ($this->db()->table('users')->where('wsc_sub', $sub)->countAllResults() > 0) {
            $this->audit('refused (linked_elsewhere)', (int) $user['id'], (string) $user['email'], 409);
            throw new CustomerSsoException('linked_elsewhere', 'This WorkSuite ID is already linked to another AI Studio account.', 409);
        }
        $this->db()->table('users')->where('id', $user['id'])->where('wsc_sub', null)->update(['wsc_sub' => $sub, 'updated_at' => date('Y-m-d H:i:s')]);
        if ($this->db()->affectedRows() < 1) {
            throw new CustomerSsoException('link_gone', 'This link request is no longer valid. Continue with WorkSuite ID again.', 409);
        }
        $this->audit("linked ({$proof})", (int) $user['id'], (string) $user['email']);
        return $this->db()->table('users')->where('id', $user['id'])->get()->getRowArray();
    }

    public static function hasPassword(array $user): bool
    {
        $h = (string) ($user['password_hash'] ?? '');
        return $h !== '' && ! str_starts_with($h, '!');
    }

    /** Audit row `wsc customer <what>` (the path is the customer callback). */
    public function audit(string $what, ?int $userId, ?string $email, int $status = 200): void
    {
        AuditFilter::record(mb_substr('wsc customer ' . $what, 0, 120), self::COOKIE_PATH . '/callback', $userId, $email, $status);
    }

    private static function key(string $kind, string $token): string
    {
        return 'wscc_' . $kind . '_' . hash('sha256', $token);
    }

    /**
     * The mailer: AI Studio's SMTP settings (Settings -> SMTP: host, port, username, password, encryption, from),
     * the same settings the notification emails use; without an SMTP host, CodeIgniter's Config\Email (email.* in .env).
     */
    public static function smtpMail(string $to, string $subject, string $body): bool
    {
        $s     = new SettingsService();
        $host  = (string) $s->get('smtp', 'host');
        $from  = (string) $s->get('smtp', 'from_email');
        $email = \Config\Services::email(null, false);
        if ($host !== '') {
            $crypto = strtolower((string) $s->get('smtp', 'encryption'));
            $email->initialize([
                'protocol' => 'smtp', 'SMTPHost' => $host, 'SMTPPort' => (int) ($s->get('smtp', 'port') ?: 587),
                'SMTPUser' => (string) $s->get('smtp', 'username'), 'SMTPPass' => (string) $s->get('smtp', 'password'),
                'SMTPCrypto' => in_array($crypto, ['tls', 'ssl'], true) ? $crypto : '', 'mailType' => 'text',
            ]);
        }
        $from = $from !== '' ? $from : (string) config('Email')->fromEmail;
        if ($from === '') return false; // no sender configured anywhere
        $email->setFrom($from, (string) ($s->get('smtp', 'from_name') ?: 'WorkSuite AI Studio'));
        $email->setTo($to);
        $email->setSubject($subject);
        $email->setMessage($body);
        return $email->send(false);
    }
}
