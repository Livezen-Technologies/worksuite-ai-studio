<?php

namespace App\Controllers\Api;

use App\Filters\AuditFilter;
use App\Models\UserModel;
use App\Services\CustomerSsoService;
use App\Services\JwtService;
use App\Services\TotpService;
use App\Services\WscAccountSync;
use App\Services\WebAuthnService;
use RuntimeException;

/**
 * Auth endpoints — JWT login/refresh/profile/logout, plus 2FA and passkey sign-in.
 *
 *   POST /api/auth/login    { email, password }   -> { user, access_token, refresh_token }
 *                                                   or { mfa_required, mfa_token }        (TOTP is on)
 *                                                   or { mfa_setup_required, mfa_token }  (2FA enforced, not set up)
 *   POST /api/auth/mfa      { mfa_token, code }    -> session (code = authenticator code or recovery code)
 *   POST /api/auth/mfa/setup          { mfa_token }                     -> { secret, uri, setup_token, expires_in, period, server_time }
 *                                                                          (each call is a new secret; the older one stops working)
 *   POST /api/auth/mfa/setup/confirm  { mfa_token, setup_token, code }  -> session + recovery_codes
 *                                                                          (409 when the key was replaced or expired)
 *   POST /api/auth/passkey/options    -> { options, challenge_token }
 *   POST /api/auth/passkey  { challenge_token, credential }            -> session
 *   POST /api/auth/refresh  { refresh_token }      -> { access_token }
 *   GET  /api/auth/profile  (Bearer)               -> { user }
 *   POST /api/auth/logout   (Bearer)               -> ok (stateless)
 */
class AuthController extends BaseApiController
{
    use Concerns\IssuesSessions;

    public const REFRESH_COOKIE = 'aistudio_refresh';
    /** The web app's access JWT (HttpOnly, Path=/api); never in localStorage (SSO-ONEAUTH). */
    public const ACCESS_COOKIE = 'aistudio_access';
    /** Sent by the web app on every call: tokens only in cookies, and the CSRF proof for cookie-carried writes. */
    public const WEB_HEADER = 'X-AIStudio-Web';

    public function login()
    {
        $in = $this->input();
        if ($errors = $this->validateFields($in, [
            'email'    => 'required|valid_email',
            'password' => 'required',
        ])) {
            return $this->failure('Please provide a valid email and password.', 422, $errors);
        }
        // Credential stuffing: 5 tries per account and 30 per IP (offices share one IP) per minute.
        if ($r = $this->limit('ip', $this->request->getIPAddress(), 30)) return $r;
        if ($r = $this->limit('email', strtolower(trim((string) $in['email'])), 5)) return $r;

        $users = new UserModel();
        $user  = $users->findByEmail(trim((string) $in['email']));
        if (! $user || ! password_verify((string) $in['password'], $user['password_hash'])) {
            return $this->failure('Invalid email or password.', 401);
        }
        if ($r = $this->localSignInRefused($user)) return $r;

        $jwt = new JwtService();
        if (! empty($user['totp_enabled_at'])) {
            return $this->ok([
                'mfa_required' => true,
                'mfa_token'    => $jwt->generateStepToken('mfa', ['sub' => (int) $user['id']]),
            ], 'Enter the code from your authenticator app.');
        }
        if (! empty($user['two_factor_required'])) {
            return $this->ok([
                'mfa_setup_required' => true,
                'mfa_token'          => $jwt->generateStepToken('mfa_setup', ['sub' => (int) $user['id']], 900),
            ], 'Your account needs two-factor authentication. Set it up to continue.');
        }

        return $this->session((int) $user['id'], 'Welcome back!');
    }

    /** Second step of a password sign-in when TOTP is on. */
    public function mfa()
    {
        $in      = $this->input();
        $payload = (new JwtService())->decodeStep((string) ($in['mfa_token'] ?? ''), 'mfa');
        if (! $payload) {
            return $this->failure('Your sign-in expired. Please start again.', 401);
        }
        if ($r = $this->throttle((int) $payload['sub'])) return $r;

        $user = (new UserModel())->findActive((int) $payload['sub']);
        if (! $user || empty($user['totp_enabled_at'])) {
            return $this->failure('Your sign-in expired. Please start again.', 401);
        }
        if (! (new TotpService())->check($user, (string) ($in['code'] ?? ''))) {
            return $this->failure('That code is not valid. Try again.', 422, ['code' => 'Invalid code.']);
        }
        if ($r = $this->localSignInRefused($user)) return $r;
        return $this->session((int) $user['id'], 'Welcome back!');
    }

    /**
     * Enforced 2FA: start (or start over) authenticator setup during sign-in. Every call issues a NEW secret and
     * kills the previous pending one ("Start over / get a new key"). The answer is no-store: the secret is shown
     * only during set-up and never cached or logged.
     */
    public function mfaSetup()
    {
        $payload = (new JwtService())->decodeStep((string) ($this->input()['mfa_token'] ?? ''), 'mfa_setup');
        $user    = $payload ? (new UserModel())->findActive((int) $payload['sub']) : null;
        if (! $user) {
            return $this->failure('Your sign-in expired. Please start again.', 401);
        }
        if (! empty($user['totp_enabled_at'])) {
            return $this->failure('Two-factor authentication is already on. Sign in again with your authenticator code.', 401);
        }
        // Each new key is a fresh secret: 10 per account per minute is plenty for "Start over".
        if ($r = $this->limit('totp-setup', (string) $user['id'], 10)) return $r;
        return $this->noStore($this->ok((new TotpService())->beginSetup((int) $user['id'], (string) $user['email'])));
    }

    public function mfaSetupConfirm()
    {
        $in      = $this->input();
        $jwt     = new JwtService();
        $payload = $jwt->decodeStep((string) ($in['mfa_token'] ?? ''), 'mfa_setup');
        $setup   = $jwt->decodeStep((string) ($in['setup_token'] ?? ''), 'totp_setup');
        if (! $payload || ! $setup || (int) $setup['sub'] !== (int) $payload['sub']) {
            return $this->failure('Your sign-in expired. Please start again.', 401);
        }
        if ($r = $this->throttle((int) $payload['sub'])) return $r;
        $user = (new UserModel())->findActive((int) $payload['sub']);
        if (! $user) {
            return $this->failure('Account is no longer active.', 401);
        }
        if ($r = $this->localSignInRefused($user)) return $r;

        $totp   = new TotpService();
        $secret = $totp->pendingSecret($setup, (int) $user['id']);
        if ($secret === null) {
            return $this->noStore($this->failure('This set-up key was replaced or has expired. Get a new key and scan it again.', 409, ['setup' => 'expired']));
        }
        $step = $totp->verify($secret, (string) ($in['code'] ?? ''));
        if ($step === null) {
            return $this->noStore($this->failure(self::CLOCK_HINT, 422, ['code' => 'Invalid code.', 'server_time' => time()]));
        }
        $codes = $totp->enable((int) $user['id'], $secret, $step);
        if ($codes === null) {
            return $this->failure('Two-factor authentication is already on. Sign in again with your authenticator code.', 401);
        }
        return $this->noStore($this->session((int) $user['id'], 'Two-factor authentication is on.', ['recovery_codes' => $codes]));
    }

    /** The wrong-code message during set-up: nearly always a phone clock that is off. */
    public const CLOCK_HINT = 'That code did not match. Check that your phone sets its date and time automatically, then enter the newest code.';

    public function passkeyOptions()
    {
        try {
            $wa = new WebAuthnService($this->request);
        } catch (RuntimeException $e) {
            return $this->failure($e->getMessage(), 400);
        }
        $challenge = WebAuthnService::challenge();
        return $this->ok([
            'options' => [
                'challenge'        => $challenge,
                'rpId'             => $wa->rpId(),
                'timeout'          => 120000,
                'userVerification' => 'required',
                'allowCredentials' => [],
            ],
            'challenge_token' => (new JwtService())->generateStepToken('webauthn_get', ['challenge' => $challenge], 180),
        ]);
    }

    public function passkey()
    {
        if ($r = $this->limit('passkey', $this->request->getIPAddress(), 10)) return $r;
        $in      = $this->input();
        $payload = (new JwtService())->decodeStep((string) ($in['challenge_token'] ?? ''), 'webauthn_get');
        $cred    = is_array($in['credential'] ?? null) ? $in['credential'] : [];
        if (! $payload) {
            return $this->failure('The passkey request expired. Please try again.', 401);
        }

        $db  = \Config\Database::connect();
        $row = $db->table('user_passkeys')->where('credential_id', (string) ($cred['id'] ?? ''))->get()->getRowArray();
        if (! $row) {
            return $this->failure('This passkey is not registered with AI Studio.', 401);
        }
        $user = (new UserModel())->findActive((int) $row['user_id']);
        if (! $user) {
            return $this->failure('Account is no longer active.', 401);
        }
        if ($r = $this->localSignInRefused($user)) return $r;
        $handle = WebAuthnService::b64uDecode((string) ($cred['response']['userHandle'] ?? ''));
        if ($handle !== '' && $handle !== (string) $user['id']) {
            return $this->failure('This passkey is not registered with AI Studio.', 401);
        }

        try {
            $count = (new WebAuthnService($this->request))->verifyAssertion($cred, (string) $payload['challenge'], $row);
        } catch (RuntimeException $e) {
            return $this->failure($e->getMessage(), 401);
        }
        $db->table('user_passkeys')->where('id', $row['id'])->update(['sign_count' => $count, 'last_used_at' => date('Y-m-d H:i:s')]);

        return $this->session((int) $user['id'], 'Welcome back!');
    }

    public function refresh()
    {
        if ($r = $this->limit('refresh', $this->request->getIPAddress(), 30)) return $r;
        $in    = $this->input();
        // API clients (MCP server) post the token; the web app relies on the HttpOnly cookie.
        $token = (string) ($in['refresh_token'] ?? '');
        if ($token === '') $token = (string) ($this->request->getCookie(self::REFRESH_COOKIE) ?? '');
        $jwt   = new JwtService();
        $payload = $token ? $jwt->decode($token) : null;

        if (! $payload || ($payload['type'] ?? '') !== 'refresh') {
            return $this->failure('Invalid or expired refresh token.', 401);
        }
        // A WorkSuite Cloud session that was signed out there (back-channel logout).
        if ((new WscAccountSync())->sessionEnded($payload)) {
            return $this->failure('Your session has ended. Please sign in again.', 401);
        }

        $full = (new UserModel())->withRoleAndPermissions((int) $payload['sub']);
        if (! $full || ($full['status'] ?? '') !== 'active') {
            return $this->failure('Account is no longer active.', 401);
        }
        // Signed out, password changed or sign-in reset since this token was issued.
        if ((int) ($full['token_version'] ?? 0) !== (int) ($payload['tv'] ?? 0)) {
            return $this->failure('Your session has ended. Please sign in again.', 401);
        }
        // 2FA became required for this account: no new tokens until it is set up at sign-in.
        if (! empty($full['two_factor_required']) && empty($full['totp_enabled_at'])) {
            return $this->failure('Two-factor authentication is now required. Please sign in again to set it up.', 401);
        }

        $access = $jwt->generateAccessToken([
            'id' => $full['id'], 'email' => $full['email'], 'name' => $full['name'],
            'role' => $full['role'] ?? 'viewer', 'token_version' => $full['token_version'] ?? 0,
        ], JwtService::sessionClaims($payload));
        $this->accessCookie($access, $jwt->accessTtl());
        $this->response->setHeader('Cache-Control', 'no-store');
        if ($this->fromWebApp()) {
            return $this->ok(['expires_in' => $jwt->accessTtl()], 'Token refreshed.');
        }

        return $this->ok([
            'access_token' => $access,
            'token_type' => 'Bearer',
            'expires_in' => $jwt->accessTtl(),
        ], 'Token refreshed.');
    }

    /** Requires JwtAuthFilter (Bearer access token). */
    public function profile()
    {
        $full = (new UserModel())->withRoleAndPermissions($this->userId());
        if (! $full) {
            return $this->failure('User not found.', 404);
        }
        return $this->ok(['user' => $full]);
    }

    public function logout()
    {
        // Revoke every token for this user: signing out ends the session on all devices, so a
        // copied or stolen token stops working too.
        (new UserModel())->revokeTokens($this->userId());
        \App\Services\WscLauncherToken::forget($this->userId());
        $this->refreshCookie('', -1);
        $this->accessCookie('', -1);
        return $this->ok(null, 'Signed out.');
    }

    /**
     * WSC_SSO_POLICY=oneauth_required: the server refuses local sign-in (password, its 2FA step, passkey)
     * for staff accounts, except the break-glass ones (WSC_SSO_BREAKGLASS: the app's ONE emergency path,
     * empty by default, every use audited).
     * Customer accounts follow AISTUDIO_ONEAUTH_CUSTOMERS instead (SSO Phase C, CustomerSsoService).
     */
    private function localSignInRefused(?array $user)
    {
        if (! $user) return null;
        $customers = service('customerSso');
        if ($customers->isCustomer($user)) {
            if (! $customers->refusesLocalSignIn($user)) return null;
            AuditFilter::record('wsc customer refused (local sign-in, oneauth_required)', '/api/auth/login', (int) $user['id'], (string) $user['email'], 403);
            return $this->failure(CustomerSsoService::REQUIRED_MESSAGE, 403);
        }
        $oidc = service('wscOidc');
        if (! $oidc->refusesLocalSignIn($user)) {
            // The one emergency path: a WSC_SSO_BREAKGLASS account signing in locally while OneAuth is required.
            if ($oidc->policy() === 'oneauth_required') {
                AuditFilter::record('wsc break-glass local sign-in (WSC_SSO_BREAKGLASS)', (string) $this->request->getUri()->getPath(), (int) $user['id'], (string) $user['email'], 200);
            }
            return null;
        }
        return $this->failure('Continue with WorkSuite ID. Password sign-in is turned off for this account.', 403);
    }

    /** At most $perMinute attempts per minute for one bucket/subject (IP, email…). */
    private function limit(string $bucket, string $subject, int $perMinute)
    {
        return service('throttler')->check('auth-' . $bucket . '-' . md5($subject), $perMinute, MINUTE)
            ? null
            : $this->failure('Too many attempts. Wait a minute and try again.', 429);
    }

    /** Secrets and recovery codes must never sit in a browser or proxy cache. */
    private function noStore($response)
    {
        return $response->setHeader('Cache-Control', 'no-store')->setHeader('Pragma', 'no-cache');
    }

    /** 5 code attempts per user per minute. */
    private function throttle(int $userId)
    {
        return service('throttler')->check("auth-mfa-{$userId}", 5, MINUTE)
            ? null
            : $this->failure('Too many attempts. Wait a minute and try again.', 429);
    }
}
