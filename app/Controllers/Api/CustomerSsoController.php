<?php

namespace App\Controllers\Api;

use App\Filters\AuditFilter;
use App\Models\UserModel;
use App\Services\CustomerSsoException;
use App\Services\CustomerSsoService;
use App\Services\JwtService;
use App\Services\WscAccountSync;
use RuntimeException;

/**
 * SSO Phase C: "Continue with WorkSuite ID" for AI Studio customers (role `customer`). See CustomerSsoService.
 *
 *   GET  /api/auth/wsc/customer/config               -> { enabled, policy }   (the sign-in page shows the buttons)
 *   GET  /api/auth/wsc/customer/start?from=&signup=1 -> 302 to WorkSuite ID (signup=1: prompt=create)
 *   GET  /api/auth/wsc/customer/callback             -> 302 /login?wsc=ok&from=… (signed in), /login/link (a
 *                                                       same-email account needs a proof), /login?wsc_error=…
 *   GET  /api/auth/wsc/customer/link                 -> { email, has_password, needs_code } of the pending link
 *   POST /api/auth/wsc/customer/link/password        { password, code } -> { linked, next } (signed in)
 *   POST /api/auth/wsc/customer/link/email           -> 202 { sent }
 *   GET  /api/auth/wsc/customer/link/confirm?token=  -> 302 /login?wsc=ok (same browser) or /login?wsc_linked=1
 *   POST /api/auth/wsc/customer/backchannel-logout   -> 200 no-store, or 400 {"error":"invalid_request"}
 *
 * AISTUDIO_ONEAUTH_CUSTOMERS=local (the default) refuses start, callback and the link routes. The back-channel
 * logout works whenever the customer client is configured, so switching back to local keeps single logout.
 */
class CustomerSsoController extends BaseApiController
{
    use Concerns\IssuesSessions;

    private function sso(): CustomerSsoService { return service('customerSso'); }

    public function config()
    {
        $sso = $this->sso();
        return $this->ok(['enabled' => $sso->enabled(), 'policy' => $sso->policy()]);
    }

    public function start()
    {
        $sso = $this->sso();
        if (! $sso->enabled()) return $this->toLogin(['wsc_error' => 'WorkSuite ID sign-in is not turned on for AI Studio.']);
        if (! service('throttler')->check('auth-wscc-' . md5($this->request->getIPAddress()), 30, MINUTE)) {
            return $this->toLogin(['wsc_error' => 'Too many attempts. Wait a minute and try again.']);
        }
        try {
            $r = $sso->start((string) $this->request->getGet('from'), in_array((string) $this->request->getGet('signup'), ['1', 'true'], true), (string) $this->request->getGet('login_hint'));
        } catch (CustomerSsoException $e) {
            return $this->toLogin(['wsc_error' => $e->getMessage()]);
        }
        $this->cookie(CustomerSsoService::STATE_COOKIE, $r['state'], CustomerSsoService::STATE_TTL);
        return $this->response->redirect($r['url'])->setHeader('Cache-Control', 'no-store');
    }

    public function callback()
    {
        $sso    = $this->sso();
        $cookie = (string) ($this->request->getCookie(CustomerSsoService::STATE_COOKIE) ?? '');
        $this->cookie(CustomerSsoService::STATE_COOKIE, '', -1); // one use, whatever happens next
        if (! $sso->enabled()) return $this->toLogin(['wsc_error' => 'WorkSuite ID sign-in is not turned on for AI Studio.']);
        try {
            $flow = $sso->consumeState((string) $this->request->getGet('state'), $cookie);
            if ((string) $this->request->getGet('error') !== '') {
                return $this->toLogin(['wsc_error' => 'WorkSuite ID sign-in was cancelled or refused.', 'from' => $flow['next']]);
            }
            $done = $sso->complete((string) $this->request->getGet('code'), $flow);
        } catch (CustomerSsoException $e) {
            return $this->toLogin(['wsc_error' => $e->getMessage()]);
        }
        if ($done['outcome'] === 'link') {
            // Rule 3: the address already has an AI Studio account. Never merged: one proof first.
            $this->cookie(CustomerSsoService::LINK_COOKIE, $sso->holdLink($done['user'], $done['claims'], $flow['next']), CustomerSsoService::LINK_TTL);
            return $this->response->redirect('/login/link')->setHeader('Cache-Control', 'no-store');
        }
        if (($err = $this->issue($done['user'], $done['claims'], $done['outcome'])) !== null) return $this->toLogin(['wsc_error' => $err]);
        return $this->toLogin(['wsc' => 'ok', 'from' => $flow['next']]);
    }

    /** What the link page shows. */
    public function linkInfo()
    {
        try {
            [, $pending] = $this->pending();
            return $this->ok($this->sso()->linkInfo($pending))->setHeader('Cache-Control', 'no-store');
        } catch (CustomerSsoException $e) {
            return $this->failure($e->getMessage(), $e->status, ['reason' => $e->reason]);
        }
    }

    /** Proof 1: the account's password (+ two-step code). Links, then signs in. */
    public function linkPassword()
    {
        if (! service('throttler')->check('auth-wscc-link-' . md5($this->request->getIPAddress()), 20, MINUTE)) {
            return $this->failure('Too many attempts. Wait a minute and try again.', 429);
        }
        try {
            [$token, $pending] = $this->pending();
            $in   = $this->input();
            $user = $this->sso()->provePassword($pending, (string) ($in['password'] ?? ''), (string) ($in['code'] ?? ''));
        } catch (CustomerSsoException $e) {
            return $this->failure($e->getMessage(), $e->status, ['reason' => $e->reason]);
        }
        $this->sso()->dropLink($token);
        $this->cookie(CustomerSsoService::LINK_COOKIE, '', -1);
        if (($err = $this->issue($user, $pending['claims'], 'linked_password')) !== null) return $this->failure($err, 403);
        return $this->ok(['linked' => true, 'next' => $pending['next']], 'Your WorkSuite ID is linked.');
    }

    /** Proof 2, step 1: mail a one-time link to the account's address. */
    public function linkEmail()
    {
        try {
            [$token, $pending] = $this->pending();
            $this->sso()->sendEmailProof($token, $pending);
        } catch (CustomerSsoException $e) {
            return $this->failure($e->getMessage(), $e->status, ['reason' => $e->reason]);
        }
        return $this->ok(['sent' => true], 'Check your inbox.', 202);
    }

    /** Proof 2, step 2: the mailed link. The browser holding the pending link is signed in; any other is only linked. */
    public function linkConfirm()
    {
        $sso = $this->sso();
        if (! $sso->enabled()) return $this->toLogin(['wsc_error' => 'WorkSuite ID sign-in is not turned on for AI Studio.']);
        $browser = (string) ($this->request->getCookie(CustomerSsoService::LINK_COOKIE) ?? '');
        try {
            $r = $sso->confirmEmailProof((string) $this->request->getGet('token'), $browser);
        } catch (CustomerSsoException $e) {
            return $this->toLogin(['wsc_error' => $e->getMessage()]);
        }
        if (! $r['sameBrowser'] || $r['pending'] === null) return $this->toLogin(['wsc_linked' => '1']);
        $this->cookie(CustomerSsoService::LINK_COOKIE, '', -1);
        if (($err = $this->issue($r['user'], $r['pending']['claims'], 'linked_email')) !== null) return $this->toLogin(['wsc_error' => $err]);
        return $this->toLogin(['wsc' => 'ok', 'from' => $r['pending']['next']]);
    }

    /**
     * Back-channel logout for the customer client (OIDC Back-Channel Logout 1.0): RS256 against its iss's JWKS,
     * iss accepted (WSC_OIDC_ACCEPTED_ISSUERS), aud = the customer client, iat within 5 minutes, exp not passed,
     * the logout event, no nonce, sub or sid, an unseen jti. sid ends that sign-in's customer sessions; sub alone
     * ends every WorkSuite ID session of that customer. Staff sessions are never touched.
     */
    public function backchannelLogout()
    {
        $sso = $this->sso();
        if (! $sso->configured()) return $this->response->setStatusCode(404);
        $bad = fn () => $this->response->setStatusCode(400)->setHeader('Cache-Control', 'no-store')->setJSON(['error' => 'invalid_request']);
        $jwt = trim((string) ($this->request->getPost('logout_token') ?? ''));
        if ($jwt === '' || strlen($jwt) > 16384 || substr_count($jwt, '.') !== 2) return $bad();
        try {
            $c = $sso->oidc()->verifyLogoutToken($jwt);
        } catch (RuntimeException $e) {
            log_message('notice', 'Customer back-channel logout refused: {msg}', ['msg' => $e->getMessage()]);
            return $bad();
        }
        $sync = new WscAccountSync();
        if (! $sync->claimJti('bclc:' . $c['jti'], max((int) ($c['exp'] ?? 0), time() + 600))) return $bad();
        $sync->endSessions(trim((string) ($c['sid'] ?? '')), trim((string) ($c['sub'] ?? '')), (new JwtService())->refreshTtl(), 'customer');
        return $this->response->setStatusCode(200)->setHeader('Cache-Control', 'no-store')->setBody('');
    }

    /**
     * Sign the customer in: the refresh cookie, marked as the customer client with the id_token's sid and iss.
     * Its lifetime is AI Studio's refresh token (14 days, not extended by use), inside OneAuth's 14 days idle /
     * 30 days. Returns an error message instead when the account cannot be signed in.
     */
    private function issue(array $user, array $claims, string $how): ?string
    {
        $users = new UserModel();
        $row   = $users->find((int) $user['id']);
        if (! $row || ($row['status'] ?? '') !== 'active') return 'Your AI Studio account is suspended. Ask AI Studio support.';
        if (! empty($row['two_factor_required']) && empty($row['totp_enabled_at'])) {
            return 'Your account needs two-factor authentication. Sign in with your password once to set it up.';
        }
        $users->update((int) $row['id'], ['last_login_at' => date('Y-m-d H:i:s')]);
        $jwt = new JwtService();
        $this->refreshCookie($jwt->generateRefreshToken((int) $row['id'], (int) ($row['token_version'] ?? 0), CustomerSsoService::sessionClaims($claims)), $jwt->refreshTtl());
        if ($how !== 'linked_password' && $how !== 'linked_email') \App\Services\WscLauncherToken::put((int) $row['id'], $this->sso()->lastAccessToken());
        $iss = (string) ($claims['iss'] ?? '');
        AuditFilter::record(mb_substr('wsc customer sign-in (' . (parse_url($iss, PHP_URL_HOST) ?: $iss) . ', ' . $how . ')', 0, 120), CustomerSsoService::COOKIE_PATH . '/callback', (int) $row['id'], (string) $row['email']);
        return null;
    }

    /** @return array{0: string, 1: array<string, mixed>} the pending-link cookie and its entry */
    private function pending(): array
    {
        $sso = $this->sso();
        if (! $sso->enabled()) throw new CustomerSsoException('off', 'WorkSuite ID sign-in is not turned on for AI Studio.', 404);
        $token   = (string) ($this->request->getCookie(CustomerSsoService::LINK_COOKIE) ?? '');
        $pending = $sso->pendingLink($token);
        if ($pending === null) throw new CustomerSsoException('link_gone', 'This link request has expired. Continue with WorkSuite ID again.', 404);
        return [$token, $pending];
    }

    private function toLogin(array $q)
    {
        $q = array_filter($q, static fn ($v) => $v !== '' && $v !== '/' && $v !== null);
        return $this->response->redirect('/login' . ($q ? '?' . http_build_query($q) : ''))->setHeader('Cache-Control', 'no-store');
    }

    private function cookie(string $name, string $value, int $maxAge): void
    {
        $this->response->setCookie([
            'name' => $name, 'value' => $value, 'expire' => $maxAge < 0 ? -1 : $maxAge,
            'path' => CustomerSsoService::COOKIE_PATH, 'prefix' => '', 'domain' => '',
            'secure' => $this->request->isSecure() || ENVIRONMENT === 'production',
            'httponly' => true,
            'samesite' => 'Lax', // must come back on the top-level redirect from WorkSuite ID and from the mailed link
        ]);
    }
}
