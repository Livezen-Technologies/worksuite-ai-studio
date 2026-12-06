<?php

namespace App\Controllers\Api\Concerns;

use App\Controllers\Api\AuthController;
use App\Models\UserModel;
use App\Services\JwtService;

/**
 * Issues a signed-in session. Shared by sign-in (AuthController) and the self-service password change
 * (SecurityController).
 *
 * The browser (requests carrying `X-AIStudio-Web: 1`) gets the session only as HttpOnly cookies: the access JWT in
 * `aistudio_access` (Path=/api, SameSite=Lax) and the refresh JWT in `aistudio_refresh` (Path=/api/auth,
 * SameSite=Strict); no token is in the JSON, so none reaches page script, localStorage or sessionStorage
 * (roadmap SSO-ONEAUTH, BFF). API clients without that header still get the tokens in the body.
 */
trait IssuesSessions
{
    /**
     * Set (or, with $maxAge < 0, clear) the HttpOnly refresh cookie, scoped to /api/auth.
     * Secure over HTTPS and always in production; plain HTTP is allowed only for local dev.
     */
    protected function refreshCookie(string $value, int $maxAge): void
    {
        $secure = $this->request->isSecure() || ENVIRONMENT === 'production';
        $this->response->setCookie([
            'name'     => AuthController::REFRESH_COOKIE,
            'value'    => $value,
            'expire'   => $maxAge < 0 ? -1 : $maxAge,
            'path'     => '/api/auth',
            'prefix'   => '',
            'domain'   => '',
            'secure'   => $secure,
            'httponly' => true,
            'samesite' => 'Strict',
        ]);
    }

    /**
     * Set (or, with $maxAge < 0, clear) the HttpOnly access cookie the web app is authenticated by (Path=/api).
     * Writes carried by this cookie must also send `X-AIStudio-Web: 1` (JwtAuthFilter, CSRF).
     */
    protected function accessCookie(string $value, int $maxAge): void
    {
        $secure = $this->request->isSecure() || ENVIRONMENT === 'production';
        $this->response->setCookie([
            'name'     => AuthController::ACCESS_COOKIE,
            'value'    => $value,
            'expire'   => $maxAge < 0 ? -1 : $maxAge,
            'path'     => '/api',
            'prefix'   => '',
            'domain'   => '',
            'secure'   => $secure,
            'httponly' => true,
            'samesite' => 'Lax',
        ]);
    }

    /** The request comes from the AI Studio web app (tokens go only into HttpOnly cookies). */
    protected function fromWebApp(): bool
    {
        return $this->request->getHeaderLine(AuthController::WEB_HEADER) === '1';
    }

    /** Issue access + refresh tokens for a fully signed-in user. */
    protected function session(int $userId, string $message, array $extra = [])
    {
        $users = new UserModel();
        $users->update($userId, ['last_login_at' => date('Y-m-d H:i:s')]);

        $full = $users->withRoleAndPermissions($userId);
        $jwt  = new JwtService();
        $refresh = $jwt->generateRefreshToken($userId, (int) ($full['token_version'] ?? 0));
        $this->refreshCookie($refresh, (new JwtService())->refreshTtl());
        $access = $jwt->generateAccessToken([
            'id' => $full['id'], 'email' => $full['email'], 'name' => $full['name'],
            'role' => $full['role'] ?? 'viewer', 'token_version' => $full['token_version'] ?? 0,
        ]);
        $this->accessCookie($access, $jwt->accessTtl());
        $this->response->setHeader('Cache-Control', 'no-store');
        if ($this->fromWebApp()) {
            return $this->ok(['user' => $full, 'expires_in' => $jwt->accessTtl()] + $extra, $message);
        }

        return $this->ok([
            'user'          => $full,
            'access_token'  => $access,
            // For API clients only; the web app keeps both tokens in HttpOnly cookies.
            'refresh_token' => $refresh,
            'token_type'    => 'Bearer',
            'expires_in'    => $jwt->accessTtl(),
        ] + $extra, $message);
    }
}
